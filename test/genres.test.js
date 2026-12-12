const test = require('node:test');
const assert = require('node:assert/strict');
const { db, insertPlay, reset, MIN } = require('./helpers');
const { setGenres, mostRepeated, wikiGenres } = require('../src/server/genres');
const stats = require('../src/server/stats');

test.beforeEach(reset);

test('the genres that repeat most win, and a narrow one replaces its broad family', () => {
  const songs = [...Array(7).fill('pop'), ...Array(10).fill('latin pop'), ...Array(4).fill('indie pop'), 'garage'];
  assert.deepEqual(mostRepeated([songs, ['pop', 'latin', 'latin', 'electronic', 'electronic']]), ['latin pop', 'electronic']);
  assert.deepEqual(mostRepeated([['alternative', 'alternative', 'pop', 'rock']]), ['alternative', 'pop', 'rock']);
  assert.deepEqual(mostRepeated([['pop']]), ['pop']);
  assert.deepEqual(mostRepeated([]), []);
});

test("the user's genres are cleaned, kept and can be undone", () => {
  insertPlay({ track: 'T', artist: 'Korashe', ts: Date.now() - 60 * MIN, ms: 3 * MIN, source: 'pc', origin: 'pc' });
  assert.deepEqual(setGenres('Korashe', [' Hyperpop ', 'hyperpop', '', 'Reggaeton']), ['hyperpop', 'reggaeton']);
  let a = stats.artist('Korashe');
  assert.deepEqual([a.genres, a.genresManual], [['hyperpop', 'reggaeton'], true]);
  setGenres('Korashe', null);
  a = stats.artist('Korashe');
  assert.equal(a.genresManual, false);
  assert.equal(db.prepare("SELECT genres_fetched f FROM artists WHERE akey = 'korashe'").get().f, null);
  assert.throws(() => setGenres('Nobody', ['pop']), /Unknown artist/);
});

test('the names of Wikidata become the usual ones, and the narrow ones win', () => {
  assert.deepEqual(wikiGenres(['reggaeton', 'trap music']), ['reggaeton', 'trap']);
  assert.deepEqual(wikiGenres(['pop music', 'reggaeton', 'Latin trap', 'hip-hop']).sort(), ['hip hop', 'latin trap', 'reggaeton']);
  assert.deepEqual(wikiGenres(['urbano music', 'drill']), ['latin urban', 'drill']);
  assert.deepEqual(wikiGenres([]), []);
});
