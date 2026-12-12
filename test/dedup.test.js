const test = require('node:test');
const assert = require('node:assert/strict');
const { insertPlay, db, MIN, T0, reset, count } = require('./helpers');

const song = { track: 'Pinky', artist: 'Korashe', album: 'DARKETONA', ms: 3 * MIN, source: 'listenbrainz' };

test.beforeEach(reset);

test('the same listen from Last.fm and Spotify is stored once', () => {
  // Last.fm reports the start time; Spotify (via ListenBrainz) the end time: one song length apart.
  assert.equal(insertPlay({ ...song, ts: T0, origin: 'lb-lastfm' }), true);
  assert.equal(insertPlay({ ...song, ts: T0 + 3 * MIN, origin: 'lb-spotify', uri: 'spotify:track:abc' }), false);
  assert.equal(count(), 1);
});

test('the kept copy is completed with the Spotify id and all credited artists', () => {
  insertPlay({ ...song, ts: T0, origin: 'lb-lastfm' });
  insertPlay({
    ...song,
    artist: 'Korashe, Kfé',
    ts: T0 + 20000,
    origin: 'lb-spotify',
    uri: 'spotify:track:abc',
    artists: ['Korashe', 'Kfé'],
  });
  const row = db.prepare('SELECT id, uri FROM plays').get();
  assert.equal(row.uri, 'spotify:track:abc');
  const names = db
    .prepare('SELECT name FROM credits WHERE play_id = ? ORDER BY pos')
    .all(row.id)
    .map((r) => r.name);
  assert.deepEqual(names, ['Korashe', 'Kfé']);
});

test('playing a song twice in a row from the same source counts twice', () => {
  insertPlay({ ...song, ts: T0, origin: 'pc', source: 'pc' });
  assert.equal(insertPlay({ ...song, ts: T0 + 3 * MIN + 5000, origin: 'pc', source: 'pc' }), true);
  assert.equal(count(), 2);
});

test('a collaboration counts for every artist, and the song is keyed by its main artist', () => {
  insertPlay({
    ...song,
    artist: 'Zara Larsson, PinkPantheress',
    track: 'Stateside',
    ts: T0,
    origin: 'lb-spotify',
    artists: ['Zara Larsson', 'PinkPantheress'],
  });
  // The same song credited only to its main artist (as Last.fm does) is recognised as the same listen.
  assert.equal(insertPlay({ ...song, artist: 'Zara Larsson', track: 'Stateside', ts: T0 + 10000, origin: 'lb-lastfm' }), false);
  const artists = db.prepare('SELECT count(DISTINCT akey) n FROM aplays').get().n;
  assert.equal(artists, 2);
});

test('listens far apart are never merged', () => {
  insertPlay({ ...song, ts: T0, origin: 'lb-lastfm' });
  assert.equal(insertPlay({ ...song, ts: T0 + 20 * MIN, origin: 'lb-spotify' }), true);
});

test('once all the artists of a song are known, every play of it credits them', () => {
  const credits = () =>
    db
      .prepare('SELECT count(*) n FROM credits GROUP BY play_id ORDER BY play_id')
      .all()
      .map((r) => r.n);
  const pc = { ...song, source: 'pc', origin: 'pc' };
  insertPlay({ ...pc, ts: T0 }); // Windows only names the main artist
  insertPlay({ ...song, ts: T0 + 60 * MIN, origin: 'lb-spotify', artist: 'Korashe, Kfé', artists: ['Korashe', 'Kfé'] });
  insertPlay({ ...pc, ts: T0 + 120 * MIN });
  assert.deepEqual(credits(), [2, 2, 2]);
  assert.equal(db.prepare("SELECT count(*) n FROM plays WHERE artist = 'Korashe, Kfé'").get().n, 3);
});

test('starting a song over is another play, from the export and from this PC', () => {
  const x = { track: 'Again', artist: 'A' };
  assert.ok(insertPlay({ ...x, ts: T0, ms: 10000, source: 'export' }));
  assert.ok(insertPlay({ ...x, ts: T0 + 20000, ms: 3 * MIN, source: 'export' })); // heard whole after a false start
  assert.ok(!insertPlay({ ...x, ts: T0 + 20000, ms: 3 * MIN, source: 'export' })); // the same file again
  assert.ok(!insertPlay({ ...x, ts: T0 + 60000, ms: 3 * MIN, source: 'export' })); // the basic export, rounded to the minute
  const y = { track: 'Pc', artist: 'A', source: 'pc', origin: 'pc' };
  assert.ok(insertPlay({ ...y, ts: T0, ms: 35000 }));
  assert.ok(insertPlay({ ...y, ts: T0 + 36000, ms: 3 * MIN }));
  assert.ok(!insertPlay({ ...y, ts: T0 + 37000, ms: 2 * MIN })); // Sonar restarted during the song
});

test('every play of a song shows the same artists, whatever text each source sends', () => {
  const x = { track: 'Edge', artists: ['Yeah Yeah Yeahs', 'Perfume Genius'], ms: 4 * MIN, source: 'listenbrainz', exact: true };
  insertPlay({ ...x, artist: 'Yeah Yeah Yeahs', ts: T0, origin: 'lb-lastfm' }); // the list is whole, the text is not
  insertPlay({ ...x, artist: 'Yeah Yeah Yeahs, Perfume Genius', ts: T0 + 60 * MIN, origin: 'lb-spotify' });
  insertPlay({ ...x, artist: 'Yeah Yeah Yeahs & Perfume Genius', ts: T0 + 120 * MIN, origin: 'lb-spotify' });
  insertPlay({ track: 'Edge', artist: 'Yeah Yeah Yeahs', ts: T0 + 180 * MIN, ms: 4 * MIN, source: 'pc', origin: 'pc' });
  const texts = db.prepare('SELECT DISTINCT artist a FROM plays').all();
  assert.deepEqual(
    texts.map((r) => r.a),
    ['Yeah Yeah Yeahs, Perfume Genius'],
  );
});
