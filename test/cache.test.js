const test = require('node:test');
const assert = require('node:assert/strict');
const { db, insertPlay, reset, T0, MIN } = require('./helpers');
const cache = require('../src/server/cache');

const x = { ms: 3 * MIN, source: 'pc', origin: 'pc' };
test.beforeEach(() => {
  reset();
  cache.clear();
});

const counter = () => {
  let n = 0;
  return {
    run: () => ++n,
    get n() {
      return n;
    },
  };
};

test('the same request is computed once while the history does not change', () => {
  const c = counter();
  insertPlay({ ...x, track: 'A', artist: 'B', ts: T0 });
  cache.get('/api/overview', 'from=0&to=10', c.run);
  cache.get('/api/overview', 'to=10&from=0', c.run); // same request, parameters in another order
  assert.equal(c.n, 1);
});

test('a new play is shown at once', () => {
  const c = counter();
  cache.get('/api/overview', 'from=0&to=10', c.run);
  insertPlay({ ...x, track: 'A', artist: 'B', ts: T0 });
  cache.get('/api/overview', 'from=0&to=10', c.run);
  assert.equal(c.n, 2);
});

test('artwork found in the background does not recompute every page at once', () => {
  const c = counter();
  cache.get('/api/overview', 'from=0&to=10', c.run);
  db.exec(`INSERT INTO tracks(tkey, image) VALUES ('a|b', 'cover')`);
  cache.get('/api/overview', 'from=0&to=10', c.run);
  assert.equal(c.n, 1, 'kept for up to 30 seconds');
  cache.clear(); // what the user changes empties it
  cache.get('/api/overview', 'from=0&to=10', c.run);
  assert.equal(c.n, 2);
});

test('a period that ends now is the same request a moment later', () => {
  const now = Date.now();
  assert.equal(cache.keyOf('/api/overview', `from=0&to=${now}`), cache.keyOf('/api/overview', `from=0&to=${now + 5000}`));
  assert.notEqual(cache.keyOf('/api/overview', 'from=0&to=1000'), cache.keyOf('/api/overview', 'from=0&to=2000'));
});

test('statistics kept in memory follow every new play and every change of artists', () => {
  const stats = require('../src/server/stats');
  insertPlay({ ...x, track: 'Uno', artist: 'Nueva', ts: T0 });
  const before = stats.overview(0, T0 + 600 * MIN, 'ms', ['topArtists', 'newArtists', 'totals', 'peaks']);
  assert.equal(before.newArtists.count, 1);
  insertPlay({ ...x, track: 'Dos', artist: 'Otra', ts: T0 + 10 * MIN });
  insertPlay({ ...x, track: 'Dos', artist: 'Otra', ts: T0 + 20 * MIN });
  const after = stats.overview(0, T0 + 600 * MIN, 'ms', ['topArtists', 'newArtists', 'totals', 'peaks']);
  assert.deepEqual(
    after.topArtists.map((a) => [a.name, a.plays]),
    [
      ['Otra', 2],
      ['Nueva', 1],
    ],
  );
  assert.equal(after.newArtists.count, 2);
  assert.equal(after.totals.artists, 2);
  assert.deepEqual([after.peaks.loop.track, after.peaks.loop.n], ['Dos', 2]);
  db.exec(`UPDATE credits SET name = 'Otra Renombrada' WHERE akey = 'otra'`);
  assert.equal(stats.overview(0, T0 + 600 * MIN, 'ms', ['topArtists']).topArtists[0].name, 'Otra Renombrada');
  assert.equal(stats.artist('Otra').rank, 1);
});
