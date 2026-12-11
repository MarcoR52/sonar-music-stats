const test = require('node:test');
const assert = require('node:assert/strict');
const { insertPlay, trimOverlaps, db, MIN, reset } = require('./helpers');
const stats = require('../src/server/stats');

const DAY = 86400000;
const at = (daysAgo, h = 12) => {
  const d = new Date();
  d.setHours(h, 0, 0, 0);
  return d.getTime() - daysAgo * DAY;
};
const play = (ts, extra = {}) => insertPlay({ track: `T${ts}`, artist: 'A', ts, ms: 3 * MIN, source: 'pc', origin: 'pc', ...extra });

test.beforeEach(reset);

test('streaks: current run and record', () => {
  [10, 9, 8, 7, 3, 1, 0].forEach((d) => play(at(d)));
  const s = stats.overview(0, Date.now() + 1).streaks;
  assert.equal(s.best.len, 4);
  assert.equal(s.current.len, 2);
  assert.equal(s.activeDays, 7);
});

test('plays under 30 s count as time but not as plays', () => {
  play(at(0, 9), { ms: 20000 });
  play(at(0, 10));
  const t = stats.overview(0, Date.now() + 1).totals;
  assert.equal(t.plays, 1);
  assert.equal(t.ms, 20000 + 3 * MIN);
});

test('a skipped Last.fm song is trimmed to where the next one starts', () => {
  const start = at(0, 8);
  insertPlay({ track: 'Skipped', artist: 'A', ts: start, ms: 4 * MIN, source: 'listenbrainz', origin: 'lb-lastfm' });
  insertPlay({ track: 'Next', artist: 'B', ts: start + MIN, ms: 3 * MIN, source: 'listenbrainz', origin: 'lb-lastfm' });
  trimOverlaps();
  assert.equal(db.prepare("SELECT ms FROM plays WHERE track = 'Skipped'").get().ms, MIN);
});

test('real listening time from this PC is never trimmed', () => {
  const start = at(0, 8);
  play(start, { track: 'Real', ms: 4 * MIN });
  play(start + MIN, { track: 'Other' });
  trimOverlaps();
  assert.equal(db.prepare("SELECT ms FROM plays WHERE track = 'Real'").get().ms, 4 * MIN);
});
