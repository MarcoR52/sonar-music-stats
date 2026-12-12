// Artwork and artist photos from public services that need no key:
//  - Songs with a Spotify id → Spotify's public oEmbed endpoint (the exact album cover).
//  - Songs without one → Deezer's public search.
//  - Artists → Spotify oEmbed when their id is known, otherwise Deezer's public search (exact name match only).
// Works in small batches, most-played first. Anything not found is retried after 30 days.
const { db, learnCredits } = require('./db');

if (!db.prepare("SELECT 1 FROM pragma_table_info('tracks') WHERE name='credits_fetched'").get())
  db.exec('ALTER TABLE tracks ADD COLUMN credits_fetched INTEGER');

const RETRY = 30 * 86400000;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const norm = (s) =>
  String(s || '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
const firstArtist = (a) =>
  String(a)
    .split(/,|&| feat\.? | ft\.? | x /i)[0]
    .trim();

async function getJSON(url) {
  const r = await fetch(url, { headers: { 'User-Agent': 'Sonar/1.0 (estadisticas personales)' } });
  if (r.status === 429) {
    await sleep(5000);
    return null;
  }
  if (!r.ok) return null;
  const j = await r.json();
  return j?.error ? null : j;
}

async function trackImage({ tkey, track, artist, uri }) {
  const id = String(uri || '').match(/^spotify:track:([A-Za-z0-9]+)$/)?.[1];
  if (id) {
    const j = await getJSON(`https://open.spotify.com/oembed?url=${encodeURIComponent(`https://open.spotify.com/track/${id}`)}`);
    if (j?.thumbnail_url) return j.thumbnail_url;
  }
  const clean = String(track)
    .replace(/[’‘]/g, "'")
    .replace(/\s*[([].*?[)\]]\s*/g, ' ')
    .trim();
  const q = `artist:"${firstArtist(artist)}" track:"${clean}"`;
  const j = await getJSON(`https://api.deezer.com/search/track?limit=1&q=${encodeURIComponent(q)}`);
  if (j?.data?.[0]?.album?.cover_medium) return j.data[0].album.cover_medium;
  // Last resort: the cover of another song from the same album and artist.
  return (
    db
      .prepare(
        `SELECT t.image FROM plays p JOIN tracks t ON t.tkey = p.tkey
    WHERE p.akey = (SELECT akey FROM plays WHERE tkey = ? LIMIT 1) AND p.album IS NOT NULL
      AND lower(p.album) = (SELECT lower(album) FROM plays WHERE tkey = ? AND album IS NOT NULL LIMIT 1)
      AND t.image IS NOT NULL LIMIT 1`,
      )
      .get(tkey, tkey)?.image || null
  );
}

async function artistImage(name, spotifyId) {
  if (spotifyId) {
    const j = await getJSON(`https://open.spotify.com/oembed?url=${encodeURIComponent(`https://open.spotify.com/artist/${spotifyId}`)}`);
    if (j?.thumbnail_url) return j.thumbnail_url;
  }
  const main = firstArtist(name);
  const j = await getJSON(`https://api.deezer.com/search/artist?limit=5&q=${encodeURIComponent(main)}`);
  const hit = (j?.data || []).find((a) => norm(a.name) === norm(main));
  // Deezer returns a generic silhouette when it has no photo: ignore it.
  return hit && !/\/artist\/\/|images\/artist\/\//.test(hit.picture_medium) ? hit.picture_medium : null;
}

// Last.fm does not report durations, so 3:20 is assumed. For such plays the real duration is looked up on Deezer.
const estRows = db.prepare('SELECT count(*) n FROM plays WHERE tkey = ? AND est = 1');
async function fixDuration({ tkey, track, artist }) {
  if (!estRows.get(tkey).n) return;
  const known = db.prepare('SELECT duration FROM tracks WHERE tkey = ?').get(tkey)?.duration;
  let dur = known;
  if (!dur) {
    const clean = String(track)
      .replace(/[’‘]/g, "'")
      .replace(/\s*[([].*?[)\]]\s*/g, ' ')
      .trim();
    const j = await getJSON(
      `https://api.deezer.com/search/track?limit=1&q=${encodeURIComponent(`artist:"${firstArtist(artist)}" track:"${clean}"`)}`,
    );
    dur = (Number(j?.data?.[0]?.duration) || 0) * 1000;
  }
  if (dur) {
    // The next sync rebuilds the timeline with this length; until then, the plays just stop being an estimate.
    db.prepare('UPDATE tracks SET duration = ? WHERE tkey = ?').run(dur, tkey);
    db.prepare('UPDATE plays SET ms = min(ms, ?), est = 0 WHERE tkey = ? AND est = 1').run(dur, tkey);
  }
}

// Songs only known by their main artist: ask Deezer who else is on them. Only an exact title and artist match counts.
async function findCredits({ tkey, track, artist }) {
  const q = `artist:"${artist}" track:"${String(track).replace(/\s*[([].*$/, '')}"`;
  const found = await getJSON(`https://api.deezer.com/search/track?limit=5&q=${encodeURIComponent(q)}`);
  const hit = found?.data?.find((s) => norm(s.title) === norm(track) && norm(s.artist.name) === norm(artist));
  const people = hit ? (await getJSON(`https://api.deezer.com/track/${hit.id}`))?.contributors : null;
  const others = (people || []).map((c) => c.name).filter((n) => norm(n) !== norm(artist));
  if (others.length) learnCredits(tkey, [artist, ...new Set(others)]);
  db.prepare('UPDATE tracks SET credits_fetched = ? WHERE tkey = ?').run(Date.now(), tkey);
}

let running = false;
async function enrich({ tracks = 150, artists = 60 } = {}) {
  if (running) return { busy: true };
  running = true;
  let t = 0,
    a = 0;
  try {
    const now = Date.now();
    const pendingTracks = db
      .prepare(
        `SELECT p.tkey, max(p.track) track, max(p.artist) artist, max(p.uri) uri
      FROM plays p LEFT JOIN tracks x ON x.tkey = p.tkey
      WHERE p.source <> 'sample' AND (x.tkey IS NULL OR (x.image IS NULL AND x.fetched < ?) OR p.est = 1)
      GROUP BY p.tkey ORDER BY sum(p.ms) DESC LIMIT ?`,
      )
      .all(now - RETRY, tracks);
    const upTrack = db.prepare(`INSERT INTO tracks(tkey, uri, image, fetched) VALUES (?,?,?,?)
      ON CONFLICT(tkey) DO UPDATE SET uri = coalesce(excluded.uri, tracks.uri), image = excluded.image, fetched = excluded.fetched`);
    for (const row of pendingTracks) {
      const img = await trackImage(row).catch(() => null);
      upTrack.run(row.tkey, row.uri, img, Date.now());
      await fixDuration(row).catch(() => {});
      if (img) t++;
      await sleep(150);
    }
    // ListenBrainz already gives the full list for what it reads from Spotify: only the rest is looked up.
    const pendingCredits = db
      .prepare(
        `SELECT p.tkey, max(p.track) track, max(p.artist) artist FROM plays p JOIN tracks x ON x.tkey = p.tkey
      WHERE p.source <> 'sample' AND x.credits_fetched IS NULL AND p.tkey NOT IN (SELECT tkey FROM song_credits)
      GROUP BY p.tkey HAVING sum(coalesce(p.origin, '') = 'lb-spotify') = 0 ORDER BY sum(p.ms) DESC LIMIT ?`,
      )
      .all(tracks);
    for (const row of pendingCredits) {
      await findCredits(row).catch(() => {});
      await sleep(150);
    }
    const pendingArtists = db
      .prepare(
        `SELECT p.akey, max(p.artist) name, max(x.spotify_id) sid FROM aplays p LEFT JOIN artists x ON x.akey = p.akey
      WHERE p.source <> 'sample' AND (x.akey IS NULL OR (x.image IS NULL AND coalesce(x.fetched, 0) < ?))
      GROUP BY p.akey ORDER BY sum(p.ms) DESC LIMIT ?`,
      )
      .all(now - RETRY, artists);
    const upArtist = db.prepare(`INSERT INTO artists(akey, name, image, fetched) VALUES (?,?,?,?)
      ON CONFLICT(akey) DO UPDATE SET image = excluded.image, fetched = excluded.fetched`);
    for (const row of pendingArtists) {
      const img = await artistImage(row.name, row.sid).catch(() => null);
      upArtist.run(row.akey, row.name, img, Date.now());
      if (img) a++;
      await sleep(150);
    }
    return { tracks: t, artists: a, checked: pendingTracks.length + pendingArtists.length };
  } finally {
    running = false;
  }
}

module.exports = { enrich };
