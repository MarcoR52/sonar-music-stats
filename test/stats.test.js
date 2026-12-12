const test = require('node:test');
const assert = require('node:assert/strict');
const { insertPlay, db, MIN, reset } = require('./helpers');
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
  play(at(1, 9), { ms: 20000 });
  play(at(1, 10));
  const t = stats.overview(0, Date.now() + 1).totals;
  assert.equal(t.plays, 1);
  assert.equal(t.ms, 20000 + 3 * MIN);
});

test('top genres add up the plays of the artists that have them', () => {
  const genre = db.prepare('INSERT OR REPLACE INTO artists(akey, name, genres) VALUES (?,?,?)');
  genre.run('a', 'A', '["pop","house"]');
  genre.run('b', 'B', '["pop"]');
  play(at(1, 9));
  play(at(1, 10));
  play(at(1, 11), { artist: 'B' });
  play(at(1, 12), { artist: 'No genre' });
  const g = stats.overview(0, Date.now() + 1, 'plays').topGenres;
  assert.deepEqual(
    g.map((x) => [x.name, x.plays, x.tracks, x.artists]),
    [
      ['pop', 3, 3, ['A', 'B']],
      ['house', 2, 2, ['A']],
    ],
  );
});

test('obsessions: days in a row on one song, most played first, with its cover', () => {
  [3, 2, 1].forEach((d) => {
    play(at(d, 9), { track: 'Once' });
    play(at(d, 10), { track: 'Twice' });
    play(at(d, 11), { track: 'Twice' });
  });
  db.prepare('INSERT OR REPLACE INTO tracks(tkey, image) VALUES (?,?)').run('twice|a', 'cover.jpg');
  const o = stats.overview(0, Date.now() + 1).obsessions;
  assert.deepEqual(
    o.map((x) => [x.track, x.len, x.image]),
    [
      ['Twice', 3, 'cover.jpg'],
      ['Once', 3, null],
    ],
  );
});

test('history: days newest first, ten songs each and paged by day', () => {
  for (let i = 0; i < 12; i++) play(at(1, 9) + i * 5 * 60000, { track: `Song ${i}` });
  play(at(2, 9), { track: 'Older' });
  const [a, b] = stats.history(0, Date.now() + 1);
  assert.deepEqual([a.n, a.rows.length, a.rows[0].track], [12, 10, 'Song 11']);
  assert.deepEqual([b.n, b.rows[0].track], [1, 'Older']);
  const next = stats.history(0, Date.now() + 1, { days: 1, before: a.day });
  assert.deepEqual(
    next.map((d) => d.day),
    [b.day],
  );
});

test('overview: only the requested statistics are computed', () => {
  play(at(1, 9));
  const full = stats.overview(0, Date.now() + 1);
  const some = stats.overview(0, full.to, 'ms', ['totals', 'streaks', 'nope']);
  assert.deepEqual(Object.keys(some), ['from', 'to', 'totals', 'streaks']);
  assert.deepEqual(some.totals, full.totals);
});

test('musical age: the five release years heard most count as the music of your 18', () => {
  db.exec('DELETE FROM tracks');
  const year = db.prepare('INSERT OR REPLACE INTO tracks(tkey, year) VALUES (?,?)');
  const now = new Date().getFullYear();
  [2004, 2005, 2006, 2007, 2008, 2020].forEach((y, i) => {
    play(at(1, 9) + i * 300000, { track: `Y${y}` });
    year.run(`y${y}|a`, y);
  });
  const { age, from, to } = stats.musicalAge(0, Date.now() + 1);
  assert.deepEqual([from, to, age], [2004, 2008, 18 + now - 2006]);
  for (let i = 0; i < 7; i++) play(at(1, 15) + i * 300000, { track: `Unknown ${i}` });
  assert.equal(stats.musicalAge(0, Date.now() + 1), null); // less than half known
});

test('wrapped: an empty period and a normal one both work', () => {
  assert.equal(stats.wrapped(0, 1).totals.plays, 0);
  play(at(1, 9));
  const w = stats.wrapped(0, Date.now() + 1);
  assert.deepEqual([w.totals.plays, w.tracks.length, w.streak.len, w.hours.filter(Boolean).length], [1, 1, 1, 1]);
});
