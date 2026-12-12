const test = require('node:test');
const assert = require('node:assert/strict');
const { insertPlay, db, T0, reset } = require('./helpers');
const { buildTimeline } = require('../src/server/timeline');
const { storeListens } = require('../src/server/listenbrainz');

const S = 1000;
const sp = (tkey, end, dur) => ({ kind: 'spotify', tkey, ts: T0 + end * S, dur: dur * S });
const lf = (tkey, ts) => ({ kind: 'lastfm', tkey, ts: T0 + ts * S, dur: 0 });
const run = (list, opts) => buildTimeline(list, opts).plays.map((p) => [p.tkey, (p.start - T0) / S, p.ms / S]);

// Raw listens as the ListenBrainz API returns them.
const raw = (kind, track, ts, dur) => ({
  listened_at: T0 / S + ts,
  track_metadata: {
    track_name: track,
    artist_name: 'A',
    additional_info:
      kind === 'sp'
        ? { music_service: 'spotify.com', submission_client: 'listenbrainz', duration_ms: dur * S, artist_names: ['A'] }
        : { submission_client: 'ListenBrainz lastfm importer v2' },
  },
});
const stored = () =>
  db
    .prepare('SELECT track, ts, ms, source FROM plays ORDER BY ts')
    .all()
    .map((r) => [r.track, (r.ts - T0) / S, r.ms / S, r.source]);

test.beforeEach(reset);

test('a play reported at its start by Last.fm and at its end by Spotify is one play', () => {
  assert.deepEqual(run([lf('a', 0), sp('a', 200, 200), lf('b', 190), sp('b', 350, 150)]), [
    ['a', 0, 200],
    ['b', 200, 150],
  ]);
});

test('scrobbles Last.fm backfilled with end times are not read as starts', () => {
  const list = [lf('x', 1000), lf('a', 1200), sp('a', 1200, 200), lf('b', 1350), sp('b', 1350, 150), lf('c', 1340), sp('c', 1600, 250)];
  list[5].ts = T0 + 1351 * S;
  const { plays, backfillUntil } = buildTimeline(list, { durationOf: () => 180 * S });
  assert.deepEqual(
    plays.map((p) => [p.tkey, (p.start - T0) / S, p.ms / S]),
    [
      ['x', 820, 180],
      ['a', 1000, 200],
      ['b', 1200, 150],
      ['c', 1351, 249],
    ],
  );
  assert.equal(backfillUntil, T0 + 1350 * S);
});

test('the same song twice in a row counts twice and is not mistaken for a backfill', () => {
  assert.deepEqual(run([lf('a', 0), sp('a', 200, 200), lf('a', 200), sp('a', 400, 200)]), [
    ['a', 0, 200],
    ['a', 200, 200],
  ]);
});

test('skipped songs keep only the time they played', () => {
  assert.deepEqual(run([sp('a', 200, 200), sp('b', 220, 180), sp('c', 420, 200)]), [
    ['a', 0, 200],
    ['b', 200, 20],
    ['c', 220, 200],
  ]);
  assert.deepEqual(run([lf('a', 0), lf('b', 100)], { durationOf: () => 200 * S }), [
    ['a', 0, 100],
    ['b', 100, 200],
  ]);
});

test('a paused song is one play of its own length', () => {
  assert.deepEqual(run([sp('z', 0, 100), lf('a', 5), sp('a', 600, 170)]).slice(1), [['a', 5, 170]]);
});

test('what this PC measured wins, whichever arrives first', () => {
  const pc = { track: 'a', artist: 'A', ts: T0 + 2 * S, ms: 195 * S, source: 'pc', origin: 'pc' };
  storeListens([raw('lf', 'a', 0)]);
  insertPlay(pc);
  assert.deepEqual(stored(), [['a', 2, 195, 'pc']]);
  storeListens([raw('lf', 'a', 0), raw('sp', 'a', 200, 200)]);
  assert.deepEqual(stored(), [['a', 2, 195, 'pc']]);
});

test('syncing again gives the same result, and late data corrects it', () => {
  storeListens([raw('lf', 'a', 0), raw('lf', 'b', 190)]);
  const full = [raw('lf', 'a', 0), raw('sp', 'a', 200, 200), raw('lf', 'b', 190), raw('sp', 'b', 350, 150)];
  storeListens(full);
  const once = stored();
  storeListens(full);
  assert.deepEqual(stored(), once);
  assert.deepEqual(once, [
    ['a', 0, 200, 'listenbrainz'],
    ['b', 200, 150, 'listenbrainz'],
  ]);
});

test('invisible characters in a title do not split a song', () => {
  storeListens([raw('lf', 'Esa nena', 0), raw('sp', '\u2060Esa nena', 174, 174)]);
  assert.equal(stored().length, 1);
});

test('dates covered by the Spotify export are left to the export', () => {
  insertPlay({ track: 'x', artist: 'A', ts: T0, ms: 100 * S, source: 'export' });
  insertPlay({ track: 'y', artist: 'A', ts: T0 + 1000 * S, ms: 100 * S, source: 'export' });
  storeListens([raw('lf', 'a', 500), raw('lf', 'b', 2000)]);
  assert.deepEqual(
    stored().map((r) => r[0]),
    ['x', 'y', 'b'],
  );
});

test('a long history is rebuilt quickly', () => {
  const listens = [];
  for (let i = 1; i <= 20000; i++) {
    const tkey = `song ${i % 500}`;
    listens.push({ kind: 'lastfm', ts: i * 200000, dur: 0, tkey }, { kind: 'spotify', ts: i * 200000 + 190000, dur: 190000, tkey });
  }
  const t = performance.now();
  const { plays } = buildTimeline(listens);
  assert.equal(plays.length, 20000);
  assert.ok(performance.now() - t < 3000); // comparing every listen with all the others took about 8 s
});

test('a song paused for an hour and then finished is one play', () => {
  assert.deepEqual(run([lf('a', 0), sp('a', 3781, 258), lf('b', 3781), sp('b', 4012, 231)]), [
    ['a', 0, 258],
    ['b', 3781, 231],
  ]);
  // with another song in between, they are two
  assert.deepEqual(run([lf('a', 0), sp('b', 500, 200), sp('a', 3781, 258)]), [
    ['a', 0, 258],
    ['b', 300, 200],
    ['a', 3523, 258],
  ]);
});
