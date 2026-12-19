// Local database (Node's built-in SQLite). A single file: <data dir>/sonar.db
const { DatabaseSync } = require('node:sqlite');
const path = require('node:path');
const fs = require('node:fs');

// The desktop app sets SONAR_DATA_DIR to its user-data folder; tests point it at a temp folder.
const DATA_DIR = process.env.SONAR_DATA_DIR || path.join(__dirname, '..', '..', 'data');
fs.mkdirSync(DATA_DIR, { recursive: true });
const DB_PATH = path.join(DATA_DIR, 'sonar.db');

const db = new DatabaseSync(DB_PATH);
db.exec(`
PRAGMA journal_mode = WAL;
PRAGMA synchronous = NORMAL;
CREATE TABLE IF NOT EXISTS plays (
  id INTEGER PRIMARY KEY,
  ts INTEGER NOT NULL,          -- start of the play, ms UTC
  ms INTEGER NOT NULL,          -- ms escuchados
  track TEXT NOT NULL,
  artist TEXT NOT NULL,
  akey TEXT NOT NULL,           -- lower(artist)
  tkey TEXT NOT NULL,           -- lower(track)|lower(artist)
  album TEXT,
  uri TEXT,
  platform TEXT,
  country TEXT,
  reason_start TEXT,
  reason_end TEXT,
  shuffle INTEGER,
  skipped INTEGER,
  offline INTEGER,
  source TEXT NOT NULL,         -- export | lastfm | spotify | sample
  est INTEGER DEFAULT 0         -- 1 = estimated duration (Last.fm does not report it)
);
CREATE INDEX IF NOT EXISTS plays_ts ON plays(ts);
CREATE INDEX IF NOT EXISTS plays_akey ON plays(akey, ts);
CREATE INDEX IF NOT EXISTS plays_tkey ON plays(tkey, ts);
CREATE TABLE IF NOT EXISTS artists (
  akey TEXT PRIMARY KEY, name TEXT, spotify_id TEXT, image TEXT, genres TEXT, fetched INTEGER
);
CREATE TABLE IF NOT EXISTS tracks (
  tkey TEXT PRIMARY KEY, uri TEXT, image TEXT, duration INTEGER, fetched INTEGER
);
-- Every artist credited on a play (collaborations count for all of them)
CREATE TABLE IF NOT EXISTS credits (play_id INTEGER NOT NULL, akey TEXT NOT NULL, name TEXT NOT NULL, pos INTEGER NOT NULL DEFAULT 0);
CREATE INDEX IF NOT EXISTS credits_play ON credits(play_id);
CREATE INDEX IF NOT EXISTS credits_akey ON credits(akey);
CREATE TRIGGER IF NOT EXISTS credits_cleanup AFTER DELETE ON plays BEGIN DELETE FROM credits WHERE play_id = old.id; END;
-- Plays seen per artist: one row per credited artist. artist = that artist, credit = the full credit text.
CREATE VIEW IF NOT EXISTS aplays AS
  SELECT p.id, p.ts, p.ms, p.track, p.tkey, p.album, p.source, p.artist AS credit, c.akey, c.name AS artist, c.pos
  FROM plays p JOIN credits c ON c.play_id = p.id;
CREATE TABLE IF NOT EXISTS kv (key TEXT PRIMARY KEY, value TEXT);
CREATE TABLE IF NOT EXISTS sync_log (
  id INTEGER PRIMARY KEY, at INTEGER, source TEXT, added INTEGER, message TEXT
);
`);

// Exact origin of each play (export, lb-spotify, lb-lastfm, pc…): tells duplicates apart from real repeats
if (!db.prepare("SELECT 1 FROM pragma_table_info('plays') WHERE name='origin'").get()) db.exec('ALTER TABLE plays ADD COLUMN origin TEXT');

// The genres corrected by the user are never replaced.
if (!db.prepare("SELECT 1 FROM pragma_table_info('artists') WHERE name='genres_manual'").get())
  db.exec('ALTER TABLE artists ADD COLUMN genres_manual INTEGER NOT NULL DEFAULT 0');
// Release year of each song (see years.js)
if (!db.prepare("SELECT 1 FROM pragma_table_info('tracks') WHERE name='year'").get())
  db.exec('ALTER TABLE tracks ADD COLUMN year INTEGER; ALTER TABLE tracks ADD COLUMN year_fetched INTEGER');

// Older plays without credits: credit their artist as it is.
db.exec(`INSERT INTO credits(play_id, akey, name, pos) SELECT id, akey, artist, 0 FROM plays p
  WHERE NOT EXISTS (SELECT 1 FROM credits c WHERE c.play_id = p.id)`);

// Earlier versions stored device names and log lines as Spanish text: convert them to codes.
db.exec(`UPDATE plays SET platform = CASE platform WHEN 'Móvil' THEN 'mobile' WHEN 'Ordenador' THEN 'computer' WHEN 'Web' THEN 'web'
  WHEN 'Altavoz' THEN 'speaker' WHEN 'TV o consola' THEN 'tv' WHEN 'Coche' THEN 'car' WHEN 'Otros' THEN 'other' ELSE platform END
  WHERE platform IN ('Móvil','Ordenador','Web','Altavoz','TV o consola','Coche','Otros')`);
db.exec(`DELETE FROM sync_log WHERE message NOT LIKE '%:%'`);

const kvGet = (k, d = null) => db.prepare('SELECT value FROM kv WHERE key=?').get(k)?.value ?? d;
const kvSet = (k, v) =>
  db.prepare('INSERT INTO kv(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').run(k, String(v));

const DUP_WINDOW = 3 * 60 * 1000;
// Some titles carry invisible characters or curly apostrophes depending on the service: they must not split a song.
const cleanText = (s) =>
  String(s)
    .replace(/[\u200b-\u200f\u2060\ufeff]/g, '')
    .trim();
// What identifies a name, however each service writes it: no case, accents, curly quotes, odd dashes or double spaces.
// The ñ stays, because it is another letter, and so do the marks of other alphabets.
const keyText = (s) =>
  cleanText(s)
    .replace(/[\u2018\u2019\u02bc\u0060\u00b4]/g, "'")
    .replace(/[\u201c\u201d\u00ab\u00bb]/g, '"')
    .replace(/[\u2010-\u2015\u2212]/g, '-')
    .replace(/\u2026/g, '...')
    .replace(/\s+/g, ' ')
    .toLowerCase()
    .normalize('NFD')
    .replace(/([a-z])(\p{M}+)/gu, (all, letter, marks) => (letter === 'n' && marks[0] === '\u0303' ? all : letter))
    .normalize('NFC');
const akeyOf = (artist) => keyText(artist);
const tkeyOf = (track, artist) => `${keyText(track)}|${akeyOf(artist)}`;
// The same play told twice by one source: both start together, or share a good part of their time (the basic Spotify
// export rounds to the minute). Starting a song over a few seconds later is another play.
const sameMoment = (ts, ms) => `(ts BETWEEN ${ts} - 60000 AND ${ts} + 60000
    AND (abs(ts - ${ts}) <= 1000 OR min(ts + ms, ${ts} + ${ms}) - max(ts, ${ts}) > 0.3 * min(ms, ${ms})))`;
// No play lasts a day: looking only one day around lets the (tkey, ts) index skip the rest of a song's plays.
const findDup = db.prepare(`SELECT id, uri FROM plays WHERE tkey = ?1 AND ts BETWEEN ?3 - 86400000 AND ?3 + 86400000 AND (
    (coalesce(origin, source) <> ?2 AND abs(ts - ?3) <= max(?5, ms + 90000)) OR ${sameMoment('?3', '?4')})
  ORDER BY abs(ts - ?3) LIMIT 1`);
const findOwn = db.prepare(`SELECT id, uri FROM plays WHERE tkey = ?1 AND source <> 'listenbrainz'
  AND ${sameMoment('?2', '?3')} LIMIT 1`);
const insertStmt = db.prepare(`INSERT INTO plays
  (ts,ms,track,artist,akey,tkey,album,uri,platform,country,reason_start,reason_end,shuffle,skipped,offline,source,est,origin)
  VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`);
const insertCredit = db.prepare('INSERT INTO credits(play_id, akey, name, pos) VALUES (?,?,?,?)');
const upgradeDup = db.prepare(
  'UPDATE plays SET uri=?, artist=?, album=coalesce(?, album), ms=CASE WHEN est=1 THEN ? ELSE ms END, est=0 WHERE id=?',
);
const dropLive = db.prepare(`DELETE FROM plays WHERE tkey = ?1 AND ts BETWEEN ?2 - 86400000 AND ?3 + 60000 AND source = 'listenbrainz'
  AND (abs(ts - ?2) <= 60000 OR (ts < ?3 AND ts + ms > ?2))`);
const dropCredits = db.prepare('DELETE FROM credits WHERE play_id=?');
// Stores the artist's Spotify id; when it is new, the artist photo is fetched again.
const upArtistId = db.prepare(`INSERT INTO artists(akey, name, spotify_id) VALUES (?,?,?)
  ON CONFLICT(akey) DO UPDATE SET spotify_id = excluded.spotify_id, image = NULL, fetched = 0
  WHERE artists.spotify_id IS NOT excluded.spotify_id`);

// A song is identified by title + main artist, so "Pinky · Korashe" and "Pinky · Korashe, Kfé" are the same.
const creditsOf = (p) => {
  const names = (p.artists?.length ? p.artists : [p.artist]).map((n) => String(n).trim()).filter(Boolean);
  return names.filter((n, i) => names.findIndex((o) => akeyOf(o) === akeyOf(n)) === i);
};
function saveCredits(id, names, ids = []) {
  names.forEach((n, i) => {
    insertCredit.run(id, akeyOf(n), n, i);
    if (ids[i]) upArtistId.run(akeyOf(n), n, ids[i]);
  });
}

// Some sources only name the main artist (Windows, Last.fm, the Spotify export). Once any source has told all the
// artists of a song, they are remembered and used for every play of it, past and future.
db.exec('CREATE TABLE IF NOT EXISTS song_credits (tkey TEXT PRIMARY KEY, artist TEXT NOT NULL, names TEXT NOT NULL)');

// Keys written with older rules: the same artist or song may be split in two. They are joined, keeping what each knew.
function joinKeys() {
  const moved = (table, col) =>
    db
      .prepare(`SELECT DISTINCT ${col} k FROM ${table}`)
      .all()
      .map(({ k }) => [k, keyText(k)])
      .filter(([a, b]) => a !== b);
  const changes = { plays: moved('plays', 'tkey'), akeys: moved('plays', 'akey'), credits: moved('credits', 'akey') };
  const tables = { artists: moved('artists', 'akey'), tracks: moved('tracks', 'tkey'), song_credits: moved('song_credits', 'tkey') };
  if (![...Object.values(changes), ...Object.values(tables)].some((l) => l.length)) return;
  tx(() => {
    for (const [a, b] of changes.plays) db.prepare('UPDATE plays SET tkey = ? WHERE tkey = ?').run(b, a);
    for (const [a, b] of changes.akeys) db.prepare('UPDATE plays SET akey = ? WHERE akey = ?').run(b, a);
    for (const [a, b] of changes.credits) db.prepare('UPDATE credits SET akey = ? WHERE akey = ?').run(b, a);
    db.exec('DELETE FROM credits WHERE rowid NOT IN (SELECT min(rowid) FROM credits GROUP BY play_id, akey)');
    for (const [table, list] of Object.entries(tables)) {
      const key = table === 'artists' ? 'akey' : 'tkey';
      for (const [a, b] of list) {
        const old = db.prepare(`SELECT * FROM ${table} WHERE ${key} = ?`).get(a);
        const now = db.prepare(`SELECT * FROM ${table} WHERE ${key} = ?`).get(b);
        if (!now) {
          db.prepare(`UPDATE ${table} SET ${key} = ? WHERE ${key} = ?`).run(b, a);
          continue;
        }
        // the genres written by the user and the longest list of artists win; otherwise, whatever is not empty
        const wins = old.genres_manual > now.genres_manual || (old.names && JSON.parse(old.names).length > JSON.parse(now.names).length);
        for (const c of Object.keys(old))
          if (c !== key && old[c] != null && (wins || now[c] == null || now[c] === '[]'))
            db.prepare(`UPDATE ${table} SET "${c}" = ? WHERE ${key} = ?`).run(old[c], b);
        db.prepare(`DELETE FROM ${table} WHERE ${key} = ?`).run(a);
      }
    }
  });
}
joinKeys();

// Change counters, kept by SQLite itself whoever writes:
// - plays: a play added or removed (the counts change at once);
// - meta: details completed in the background (the full list of artists, a duration, a cover, genres);
// - history: anything that changes what the plays add up to (plays or their artists), for results kept in memory.
db.exec(`CREATE TABLE IF NOT EXISTS revs (name TEXT PRIMARY KEY, n INTEGER NOT NULL DEFAULT 0);
  INSERT OR IGNORE INTO revs(name, n) VALUES ('plays', 0), ('meta', 0), ('history', 0);`);
for (const [table, op, rev] of [
  ['plays', 'INSERT', 'plays'],
  ['plays', 'DELETE', 'plays'],
  ['plays', 'UPDATE', 'meta'],
  ...['credits', 'artists', 'tracks', 'song_credits'].flatMap((t) => ['INSERT', 'UPDATE', 'DELETE'].map((o) => [t, o, 'meta'])),
  ...['plays', 'credits'].flatMap((t) => ['INSERT', 'UPDATE', 'DELETE'].map((o) => [t, o, 'history'])),
])
  db.exec(`CREATE TRIGGER IF NOT EXISTS rev_${rev}_${table}_${op.toLowerCase()} AFTER ${op} ON ${table}
    BEGIN UPDATE revs SET n = n + 1 WHERE name = '${rev}'; END`);
// Triggers of an earlier build, named before the history counter existed
for (const { name } of db.prepare(`SELECT name FROM sqlite_master WHERE type = 'trigger' AND name GLOB 'rev_*'`).all())
  if (!/^rev_(plays|meta|history)_[a-z_]+_(insert|update|delete)$/.test(name)) db.exec(`DROP TRIGGER "${name}"`);
const getSong = db.prepare('SELECT artist, names FROM song_credits WHERE tkey = ?');
const setSong = db.prepare(`INSERT INTO song_credits(tkey, artist, names) VALUES (?,?,?)
  ON CONFLICT(tkey) DO UPDATE SET artist = excluded.artist, names = excluded.names`);
const poorer = db.prepare(`SELECT id FROM plays p WHERE tkey = ? AND (SELECT count(*) FROM credits c WHERE c.play_id = p.id) < ?`);
const setArtist = db.prepare('UPDATE plays SET artist = ? WHERE id = ?');
// Some services send every artist in a list and only the main one as text: the text has to name them all.
const creditText = (names, text) => (text && names.every((n) => keyText(text).includes(keyText(n))) ? text : names.join(', '));
function learnCredits(tkey, names, text) {
  const artist = creditText(names, text);
  const known = getSong.get(tkey);
  if (names.length < 2 || (known && JSON.parse(known.names).length >= names.length)) return false;
  setSong.run(tkey, artist, JSON.stringify(names));
  for (const { id } of poorer.all(tkey, names.length)) {
    setArtist.run(artist, id);
    dropCredits.run(id);
    saveCredits(id, names);
  }
  return true;
}
// The fullest artist list known for this play: its own or the remembered one.
function fullCredits(tkey, names, p) {
  learnCredits(tkey, names, p.artist);
  const known = getSong.get(tkey);
  const list = known ? JSON.parse(known.names) : names;
  if (list.length > names.length) return { names: list, artist: known.artist, ids: [] };
  // every play of a song shows the same text
  const same = known && list.length === names.length && names.every((n) => list.some((o) => keyText(o) === keyText(n)));
  return { names, artist: same ? known.artist : creditText(names, p.artist), ids: p.artistIds };
}
// Songs stored with an incomplete text, or with a different one in each play.
for (const { tkey, artist, names } of db.prepare('SELECT * FROM song_credits').all()) {
  const text = creditText(JSON.parse(names), artist);
  if (text !== artist) db.prepare('UPDATE song_credits SET artist = ? WHERE tkey = ?').run(text, tkey);
  db.prepare('UPDATE plays SET artist = ?1 WHERE tkey = ?2 AND artist <> ?1').run(text, tkey);
}
for (const r of db
  .prepare(
    `SELECT p.tkey, p.artist, (SELECT json_group_array(name) FROM (SELECT name FROM credits WHERE play_id = p.id ORDER BY pos)) names,
      max((SELECT count(*) FROM credits WHERE play_id = p.id)) n
    FROM plays p WHERE p.tkey NOT IN (SELECT tkey FROM song_credits) GROUP BY p.tkey HAVING n > 1`,
  )
  .all())
  learnCredits(r.tkey, JSON.parse(r.names), r.artist);

// Completes a stored play with what another source knows: Spotify id, full artist credit and album.
function completePlay(id, p) {
  const names = creditsOf(p);
  const full = fullCredits(tkeyOf(p.track, names[0]), names, p);
  upgradeDup.run(p.uri ?? null, full.artist, p.album ?? null, Math.round(p.ms || 0), id);
  dropCredits.run(id);
  saveCredits(id, full.names, full.ids);
}

// Inserts a play unless it is a duplicate (see findDup). Returns true when it was added.
// If the stored copy has no Spotify id and the new one does, the stored copy is completed with it.
function insertPlay(p) {
  if (!p.track || !p.artist || !Number.isFinite(p.ts)) return false;
  const names = creditsOf(p);
  const tkey = tkeyOf(p.track, names[0]);
  const origin = p.origin || p.source;
  // What this PC measured replaces ListenBrainz's approximation of the same play (the next sync completes its credits).
  if (origin === 'pc') dropLive.run(tkey, p.ts, p.ts + Math.round(p.ms || 0));
  // `exact` plays were already matched against the other sources (see timeline.js).
  const dup = p.exact
    ? null
    : origin === 'pc'
      ? findOwn.get(tkey, p.ts, Math.round(p.ms || 0))
      : findDup.get(tkey, origin, p.ts, Math.round(p.ms || 0), Math.max(DUP_WINDOW, Math.round(p.ms || 0) + 90000));
  if (dup) {
    if (!dup.uri && p.uri) completePlay(dup.id, p);
    return false;
  }
  const full = fullCredits(tkey, names, p);
  const r = insertStmt.run(
    p.ts,
    Math.max(0, Math.round(p.ms || 0)),
    p.track,
    full.artist,
    akeyOf(names[0]),
    tkey,
    p.album ?? null,
    p.uri ?? null,
    p.platform ?? null,
    p.country ?? null,
    p.reason_start ?? null,
    p.reason_end ?? null,
    p.shuffle == null ? null : +!!p.shuffle,
    p.skipped == null ? null : +!!p.skipped,
    p.offline == null ? null : +!!p.offline,
    p.source,
    p.est ? 1 : 0,
    origin,
  );
  saveCredits(r.lastInsertRowid, full.names, full.ids);
  return true;
}

function tx(fn) {
  db.exec('BEGIN');
  try {
    const r = fn();
    db.exec('COMMIT');
    return r;
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
}

// A consistent copy of the whole history, without the ListenBrainz session: a copy may end up in other hands. It is
// written apart and then put in place, so an existing file is replaced and a failure never leaves half a copy.
function snapshot(file) {
  const tmp = `${file}.tmp`;
  fs.rmSync(tmp, { force: true });
  try {
    db.prepare('VACUUM INTO ?').run(tmp);
    forgetSession(tmp);
    fs.renameSync(tmp, file);
  } catch (e) {
    fs.rmSync(tmp, { force: true });
    throw e;
  }
}
function forgetSession(file) {
  const copy = new DatabaseSync(file);
  try {
    copy.exec(`PRAGMA secure_delete = ON; DELETE FROM kv WHERE key = 'setting:listenbrainzCookie'`);
  } finally {
    copy.close();
  }
}

function log(source, added, message) {
  db.prepare('INSERT INTO sync_log(at,source,added,message) VALUES(?,?,?,?)').run(Date.now(), source, added, message);
}

module.exports = {
  snapshot,
  forgetSession,
  akeyOf,
  joinKeys,
  keyText,
  cleanText,
  completePlay,
  learnCredits,
  tkeyOf,
  db,
  DB_PATH,
  DATA_DIR,
  kvGet,
  kvSet,
  insertPlay,
  tx,
  log,
};
