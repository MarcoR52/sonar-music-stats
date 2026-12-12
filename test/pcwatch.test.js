const test = require('node:test');
const assert = require('node:assert/strict');
const { db, reset } = require('./helpers');
const { onState } = require('../src/server/pcwatch');

test.beforeEach(reset);

// One song seen every 2 s; `here(second)` says whether this PC is the one sounding.
let t = Date.now() - 3600000;
function listen(title, seconds, here) {
  for (let s = 0; s <= seconds; s += 2) {
    t += 2000;
    const playing = { title, artist: 'A', album: 'Al', status: 'Playing', pos: s * 1000, dur: seconds * 1000, here: here(s) };
    onState({ t, playing });
  }
  onState({ t: (t += 2000), playing: null });
}
const platform = (title) => db.prepare('SELECT platform FROM plays WHERE track = ?').get(title)?.platform;

test('a song that sounds on another device is not credited to this PC', () => {
  listen('Here', 120, () => true);
  listen('Tablet', 120, () => false);
  listen('Moved early', 120, (s) => s < 20);
  listen('Unknown', 120, () => undefined); // Windows does not say: as always, this PC
  assert.deepEqual(['Here', 'Tablet', 'Moved early', 'Unknown'].map(platform), ['computer', 'elsewhere', 'elsewhere', 'computer']);
});
