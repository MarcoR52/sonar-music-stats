const test = require('node:test');
const assert = require('node:assert/strict');
const { insertPlay, db, MIN, T0, reset, count } = require('./helpers');
const { importExport, parseExport, simplifyPlatform } = require('../src/server/importer');

const entry = (i, extra = {}) => ({
  ts: new Date(T0 + i * 4 * MIN + 3 * MIN).toISOString(),
  ms_played: 3 * MIN,
  platform: 'android OS 14',
  master_metadata_track_name: `Song ${i}`,
  master_metadata_album_artist_name: 'Artist',
  master_metadata_album_album_name: 'Album',
  spotify_track_uri: `spotify:track:${i}`,
  reason_start: 'clickrow',
  reason_end: 'trackdone',
  shuffle: false,
  skipped: false,
  offline: false,
  ...extra,
});

test.beforeEach(reset);

test('imports the extended streaming history and skips podcasts', () => {
  const r = importExport([
    entry(0),
    entry(1),
    { ts: new Date(T0).toISOString(), ms_played: 60000, master_metadata_track_name: null, episode_name: 'A podcast' },
  ]);
  assert.equal(r.added, 2);
  const row = db.prepare('SELECT ts, ms, platform FROM plays ORDER BY ts LIMIT 1').get();
  assert.equal(row.ts, T0, 'the export end time is turned into a start time');
  assert.equal(row.platform, 'mobile');
});

test('importing the same file again adds nothing', () => {
  importExport([entry(0), entry(1)]);
  const again = importExport([entry(0), entry(1)]);
  assert.deepEqual([again.added, again.repeated], [0, 2], 'it says the plays were already there');
  assert.equal(count(), 2);
});

test('the export replaces what ListenBrainz captured for the same dates', () => {
  insertPlay({ track: 'Live only', artist: 'Someone', ts: T0 + 2 * MIN, ms: 3 * MIN, source: 'listenbrainz', origin: 'lb-lastfm' });
  importExport([entry(0), entry(1)]);
  assert.equal(db.prepare("SELECT count(*) n FROM plays WHERE source = 'listenbrainz'").get().n, 0);
});

test('also accepts the basic one-year export', () => {
  const r = importExport([{ endTime: '2026-01-15 10:03', artistName: 'Artist', trackName: 'Basic', msPlayed: 180000 }]);
  assert.equal(r.added, 1);
});

test('says why a file is refused, and refusing it changes nothing', () => {
  insertPlay({ track: 'Live only', artist: 'Someone', ts: T0, ms: 3 * MIN, source: 'listenbrainz', origin: 'lb-lastfm' });
  const code = (f) => {
    try {
      f();
    } catch (e) {
      return e.code;
    }
  };
  assert.equal(
    code(() => parseExport('%PDF-1.4 ...')),
    'notJson',
  );
  assert.equal(
    code(() => parseExport('{"hello":"world"}')),
    'notSpotify',
  );
  assert.equal(
    code(() => parseExport('[]')),
    'notSpotify',
  );
  assert.equal(
    code(() => parseExport('[{"name":"a playlist"}]')),
    'notSpotify',
  );
  const video = [{ ts: new Date(T0).toISOString(), ms_played: 60000, master_metadata_track_name: null, episode_name: 'A video' }];
  assert.equal(
    code(() => importExport(parseExport(JSON.stringify(video)))),
    'noSongs',
  );
  assert.equal(count(), 1, 'the ListenBrainz play is still there');
});

test('device names are stored as codes', () => {
  assert.equal(simplifyPlatform('windows 10 (10.0.19045; x64)'), 'computer');
  assert.equal(simplifyPlatform('web_player windows 10'), 'web');
  assert.equal(simplifyPlatform('iOS 17.1 (iPhone15,2)'), 'mobile');
});
