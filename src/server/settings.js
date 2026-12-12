// User settings, stored in the local database (never in files of the app or the repository).
const fs = require('node:fs');
const path = require('node:path');
const { db, DATA_DIR, kvGet, kvSet, forgetSession } = require('./db');

const KEYS = {
  language: 'en', // 'en' | 'es'
  listenbrainzUser: '',
  lastfmUser: '',
  listenbrainzCookie: '', // secret: encrypted, and never sent back to the interface
  launchAtLogin: '1',
};
const SECRET = 'listenbrainzCookie';
const MARK = 'enc:';

// The desktop app lends the encryption of Windows, tied to the user's account: the stored value is useless elsewhere.
let vault = null; // { encrypt(text) → Buffer, decrypt(Buffer) → text }

function get(k) {
  const v = kvGet(`setting:${k}`, KEYS[k] ?? '');
  if (k !== SECRET || !v.startsWith(MARK)) return v;
  try {
    return vault ? vault.decrypt(Buffer.from(v.slice(MARK.length), 'base64')) : '';
  } catch {
    return ''; // from another PC or account: it has to be written again
  }
}
function set(k, v) {
  if (!(k in KEYS)) return;
  let value = v == null ? '' : String(v);
  if (k === SECRET && value && vault) value = MARK + vault.encrypt(value).toString('base64');
  kvSet(`setting:${k}`, value);
}

// Turns the encryption on. A session stored as plain text by an older version is encrypted, and wiped from the pages of
// the database and from the automatic copies that still had it.
function useVault(v) {
  vault = v;
  const stored = kvGet(`setting:${SECRET}`, '');
  if (!stored || stored.startsWith(MARK)) return;
  db.exec('PRAGMA secure_delete = ON');
  set(SECRET, stored);
  db.exec('VACUUM; PRAGMA wal_checkpoint(TRUNCATE)');
  for (const f of fs.readdirSync(DATA_DIR))
    if (/^sonar-before-.*\.db$/.test(f))
      try {
        forgetSession(path.join(DATA_DIR, f));
      } catch {
        // a damaged copy: nothing to clean
      }
}

// What the interface may see: everything except the secret, which is reported as present/absent.
function publicSettings() {
  const out = {};
  for (const k of Object.keys(KEYS)) out[k] = k === SECRET ? undefined : get(k);
  out.hasListenbrainzCookie = !!get(SECRET);
  return out;
}

function update(patch = {}) {
  for (const [k, v] of Object.entries(patch)) {
    if (k === SECRET && v === undefined) continue;
    set(k, typeof v === 'string' ? v.trim() : v);
  }
  return publicSettings();
}

module.exports = { get, set, update, publicSettings, useVault };
