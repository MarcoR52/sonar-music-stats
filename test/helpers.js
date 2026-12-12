// Each test file runs in its own process with a fresh, empty database in a temp folder.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

process.env.SONAR_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'sonar-test-'));
const db = require('../src/server/db');

const MIN = 60000;
const T0 = Date.UTC(2026, 0, 15, 10, 0, 0);
const reset = () => db.db.exec('DELETE FROM plays; DELETE FROM credits; DELETE FROM sync_log; DELETE FROM kv; DELETE FROM song_credits;');
const count = () => db.db.prepare('SELECT count(*) n FROM plays').get().n;

module.exports = { ...db, MIN, T0, reset, count };
