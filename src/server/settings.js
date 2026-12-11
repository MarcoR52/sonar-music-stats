// User settings, stored in the local database (never in files of the app or the repository).
const { kvGet, kvSet } = require('./db');

const KEYS = {
  language: 'en', // 'en' | 'es'
  listenbrainzUser: '',
  lastfmUser: '',
  listenbrainzCookie: '', // secret: never sent back to the interface
  launchAtLogin: '1',
};

const get = (k) => kvGet(`setting:${k}`, KEYS[k] ?? '');
const set = (k, v) => {
  if (k in KEYS) kvSet(`setting:${k}`, v == null ? '' : String(v));
};

// What the interface may see: everything except the secret, which is reported as present/absent.
function publicSettings() {
  const out = {};
  for (const k of Object.keys(KEYS)) out[k] = k === 'listenbrainzCookie' ? undefined : get(k);
  out.hasListenbrainzCookie = !!get('listenbrainzCookie');
  return out;
}

function update(patch = {}) {
  for (const [k, v] of Object.entries(patch)) {
    if (k === 'listenbrainzCookie' && v === undefined) continue;
    set(k, typeof v === 'string' ? v.trim() : v);
  }
  return publicSettings();
}

module.exports = { get, set, update, publicSettings };
