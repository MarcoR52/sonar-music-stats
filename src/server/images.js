// Artwork and artist photos from public services that need no key:
//  - Songs with a Spotify id → Spotify's public oEmbed endpoint (the exact album cover).
//  - Songs without one → Deezer's public search.
//  - Artists → Spotify oEmbed when their id is known, otherwise Deezer's public search (exact name match only).
// Works in small batches, most-played first. Anything not found is retried after 30 days.
const { db, learnCredits } = require('./db');
const { request } = require('./net');
const { withoutEdition } = require('./titles');

if (!db.prepare("SELECT 1 FROM pragma_table_info('tracks') WHERE name='credits_fetched'").get())
  db.exec('ALTER TABLE tracks ADD COLUMN credits_fetched INTEGER');

const RETRY = 30 * 86400000;
// What is being listened to these days and has no picture yet (a new release, for example) is looked up more often.
const SOON = 2 * 86400000;
const LATELY = 14 * 86400000;
const region = new Intl.Locale(Intl.DateTimeFormat().resolvedOptions().locale).region;
const STORES = [...new Set([region, 'US'].filter(Boolean))];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const norm = (s) =>
  String(s || '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
const firstArtist = (a) =>
  String(a)
    .split(/,|&| feat\.? | ft\.? | x /i)[0]
    .trim();

// null = "it is not there". When the service is busy or there is no connection it throws, and the search is left for the
// next pass instead of for next month.
async function getJSON(url) {
  const r = await request(url, { headers: { 'User-Agent': 'Sonar/1.0 (estadisticas personales)' } });
  if (r.status === 429 || r.status >= 500) throw new Error(`${new URL(url).hostname} answered ${r.status}`);
  if (!r.ok) return null;
  const j = await r.json();
  if (j?.error?.code === 4) throw new Error('Deezer is busy');
  return j?.error ? null : j;
}
const GIVE_UP = 4; // failures in a row: there is no connection

// The title as other services may have it: whole, without the edition, the brackets, the "feat." or the last " - …".
function titlesOf(track) {
  const plain = String(track).replace(/[’‘]/g, "'");
  const base = withoutEdition(plain);
  const open = base.replace(/\s*[([].*?[)\]]\s*/g, ' ').trim();
  const solo = open.replace(/\s+(feat|ft|with)\.?\s.*$/i, '');
  return [...new Set([open, solo, solo.replace(/\s+-\s+.*$/, ''), base, plain].map((t) => t.trim()).filter(Boolean))];
}
// A result only counts when it is the same artist and its title begins like the one looked for.
async function searchCover(track, artist) {
  const titles = titlesOf(track);
  const shortest = norm(titles.reduce((a, b) => (b.length < a.length ? b : a)));
  const good = (title, who) =>
    (norm(title) === shortest || norm(title).startsWith(`${shortest} `)) && ` ${norm(who)} `.includes(` ${norm(artist)} `);
  for (const title of titles) {
    const q = encodeURIComponent(`artist:"${artist}" track:"${title}"`);
    const hit = (await getJSON(`https://api.deezer.com/search/track?limit=10&q=${q}`))?.data?.find((x) => good(x.title, x.artist.name));
    if (hit?.album?.cover_medium) return hit.album.cover_medium;
    await sleep(120);
  }
  for (const country of STORES) {
    const q = encodeURIComponent(`${artist} ${titles[1] || titles[0]}`);
    const j = await getJSON(`https://itunes.apple.com/search?entity=song&country=${country}&limit=10&term=${q}`);
    const hit = j?.results?.find((x) => x.artworkUrl100 && good(x.trackName, x.artistName));
    if (hit) return hit.artworkUrl100.replace('100x100', '600x600');
    await sleep(400);
  }
  return null;
}

async function trackImage({ tkey, track, artist, uri }) {
  const id = String(uri || '').match(/^spotify:track:([A-Za-z0-9]+)$/)?.[1];
  if (id) {
    const j = await getJSON(`https://open.spotify.com/oembed?url=${encodeURIComponent(`https://open.spotify.com/track/${id}`)}`);
    if (j?.thumbnail_url) return j.thumbnail_url;
  }
  const found = await searchCover(track, firstArtist(artist));
  if (found) return found;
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
    const clean = withoutEdition(track)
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
      WHERE p.source <> 'sample' AND (x.tkey IS NULL OR (x.image IS NULL AND x.fetched < iif(p.ts > ?1, ?2, ?3)) OR p.est = 1
        OR (x.image IS NULL AND x.uri IS NULL AND p.uri IS NOT NULL)) -- its Spotify id has arrived: the exact cover is there
      GROUP BY p.tkey ORDER BY sum(p.ms) DESC LIMIT ?4`,
      )
      .all(now - LATELY, now - SOON, now - RETRY, tracks);
    const upTrack = db.prepare(`INSERT INTO tracks(tkey, uri, image, fetched) VALUES (?,?,?,?)
      ON CONFLICT(tkey) DO UPDATE SET uri = coalesce(excluded.uri, tracks.uri), image = excluded.image, fetched = excluded.fetched`);
    let failed = 0;
    for (const row of pendingTracks) {
      let img;
      try {
        img = await trackImage(row);
        failed = 0;
      } catch {
        if (++failed >= GIVE_UP) return { offline: true };
        await sleep(3000);
        continue;
      }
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
      WHERE p.source <> 'sample' AND (x.akey IS NULL OR (x.image IS NULL AND coalesce(x.fetched, 0) < iif(p.ts > ?1, ?2, ?3)))
      GROUP BY p.akey ORDER BY sum(p.ms) DESC LIMIT ?4`,
      )
      .all(now - LATELY, now - SOON, now - RETRY, artists);
    const upArtist = db.prepare(`INSERT INTO artists(akey, name, image, fetched) VALUES (?,?,?,?)
      ON CONFLICT(akey) DO UPDATE SET image = excluded.image, fetched = excluded.fetched`);
    failed = 0;
    for (const row of pendingArtists) {
      let img;
      try {
        img = await artistImage(row.name, row.sid);
        failed = 0;
      } catch {
        if (++failed >= GIVE_UP) return { offline: true };
        await sleep(3000);
        continue;
      }
      upArtist.run(row.akey, row.name, img, Date.now());
      if (img) a++;
      await sleep(150);
    }
    return { tracks: t, artists: a, checked: pendingTracks.length + pendingArtists.length };
  } finally {
    running = false;
  }
}

module.exports = { enrich, searchCover, titlesOf };
