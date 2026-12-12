const test = require('node:test');
const assert = require('node:assert/strict');
const { db, insertPlay, keyText, joinKeys, reset, T0, MIN } = require('./helpers');
const stats = require('../src/server/stats');

test.beforeEach(() => {
  reset();
  db.exec('DELETE FROM artists; DELETE FROM tracks');
});

test('the same name written in other ways is the same; different letters are not', () => {
  for (const [a, b] of [
    ['Eladio Carrión', 'Eladio Carrion'],
    ['Björk', 'BJORK'],
    ['Beyoncé', 'Beyonce\u0301'],
    ['What’s Ur Vibe?', "What's Ur Vibe?"],
    ['“Heroes”', '"Heroes"'],
    ['A – B', 'A - B'],
    ['Wait…', 'Wait...'],
    ['Fred  again..', 'Fred again..'],
  ])
    assert.equal(keyText(a), keyText(b), `${a} / ${b}`);
  for (const [a, b] of [
    ['Niño', 'Nino'],
    ['が', 'か'],
    ['й', 'и'],
    ['Stars', 'Star'],
  ])
    assert.notEqual(keyText(a), keyText(b), `${a} / ${b}`);
});

test('an artist with and without accent is one, and search does not care', () => {
  const x = { ms: 3 * MIN, source: 'pc', origin: 'pc' };
  insertPlay({ ...x, track: 'Uno', artist: 'Eladio Carrion', ts: T0 });
  insertPlay({ ...x, track: 'Dós', artist: 'Eladio Carrión', artists: ['Eladio Carrión', 'Eladio Carrion'], ts: T0 + 10 * MIN });
  const top = stats.overview(0, T0 + 60 * MIN).topArtists;
  assert.deepEqual(
    top.map((a) => [a.name, a.plays]),
    [['Eladio Carrión', 2]],
  );
  for (const q of ['carrion', 'Carrión']) assert.equal(stats.search(q).artists.length, 1);
  assert.equal(stats.search('dos').tracks[0].name, 'Dós');
});

test('what older versions split is joined without losing anything', () => {
  const x = { ms: 3 * MIN, source: 'pc', origin: 'pc' };
  insertPlay({ ...x, track: 'Canción', artist: 'Eladio Carrion', ts: T0 });
  insertPlay({ ...x, track: 'Canción', artist: 'Eladio Carrion', ts: T0 + 10 * MIN });
  // as an older version would have left the second one
  db.exec(`UPDATE plays SET tkey = 'canción|eladio carrión', akey = 'eladio carrión' WHERE ts > ${T0}`);
  db.exec(`UPDATE credits SET akey = 'eladio carrión', name = 'Eladio Carrión' WHERE play_id = (SELECT max(id) FROM plays)`);
  db.exec(`INSERT INTO artists(akey, name, genres, genres_manual) VALUES ('eladio carrión', 'Eladio Carrión', '["trap"]', 1)`);
  db.exec(`INSERT INTO artists(akey, name, image, genres) VALUES ('eladio carrion', 'Eladio Carrion', 'photo', '["pop"]')`);
  db.exec(`INSERT INTO tracks(tkey, image) VALUES ('canción|eladio carrión', 'cover'), ('cancion|eladio carrion', NULL)`);
  joinKeys();
  const a = stats.artist('Eladio Carrión');
  assert.deepEqual([a.name, a.plays, a.tracks, a.image, a.genres, a.genresManual], ['Eladio Carrión', 2, 1, 'photo', ['trap'], true]);
  assert.equal(a.topTracks[0].image, 'cover');
  assert.equal(db.prepare('SELECT count(*) n FROM artists').get().n, 1);
  joinKeys(); // nothing left to do
  assert.equal(stats.artist('eladio carrion').plays, 2);
});
