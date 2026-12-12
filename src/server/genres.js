// Artist genres from public services that need no key:
//  - MusicBrainz (community genres), finding the artist by Spotify id, or by name when the match is unambiguous.
//  - iTunes, reading the genre of one of the artist's songs, when MusicBrainz has none.
// Most-played artists first, in small batches. Artists without genres are looked up again after 30 days.
const { db } = require('./db');

const RETRY = 30 * 86400000;
const PER_ARTIST = 3;
const MB = 'https://musicbrainz.org/ws/2';
const HEADERS = { 'User-Agent': 'Sonar/1.1 ( https://github.com/MarcoR52/sonar-music-stats )' };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const same = (a, b) => String(a).trim().toLowerCase() === String(b).trim().toLowerCase();

if (!db.prepare("SELECT 1 FROM pragma_table_info('artists') WHERE name='genres_fetched'").get())
  db.exec('ALTER TABLE artists ADD COLUMN genres_fetched INTEGER');

// null = "not there"; throws when the service is busy, so the artist is tried again in the next pass.
async function getJSON(url) {
  const r = await fetch(url, { headers: HEADERS });
  if (r.status === 404) return null;
  if (!r.ok) throw new Error(`${new URL(url).hostname} answered ${r.status}`);
  return r.json();
}
async function musicbrainz(pathAndQuery) {
  for (let i = 0; ; i++) {
    await sleep(1100); // MusicBrainz allows one request per second
    try {
      return await getJSON(`${MB}/${pathAndQuery}`);
    } catch (e) {
      if (i >= 2) throw e;
    }
  }
}

const topGenreNames = (genres = []) =>
  [...genres]
    .filter((g) => g.count > 0)
    .sort((a, b) => b.count - a.count)
    .slice(0, PER_ARTIST)
    .map((g) => g.name.toLowerCase());

async function fromMusicBrainz({ name, sid }) {
  let id = null;
  if (sid) {
    const resource = encodeURIComponent(`https://open.spotify.com/artist/${sid}`);
    const j = await musicbrainz(`url?resource=${resource}&inc=artist-rels&fmt=json`);
    id = j?.relations?.find((r) => r.artist)?.artist.id;
  } else {
    const j = await musicbrainz(`artist?query=${encodeURIComponent(`artist:"${name.replace(/"/g, '')}"`)}&limit=5&fmt=json`);
    const exact = (j?.artists || []).filter((a) => same(a.name, name));
    if (exact.length === 1) id = exact[0].id;
  }
  if (!id) return [];
  return topGenreNames((await musicbrainz(`artist/${id}?inc=genres&fmt=json`))?.genres);
}

// Local artists are often missing from the US store: this PC's country is tried too.
const REGION = new Intl.Locale(Intl.DateTimeFormat().resolvedOptions().locale).region;
const STORES = [...new Set(['US', REGION].filter(Boolean))];
const ITUNES = { 'hip-hop/rap': 'hip hop', 'r&b/soul': 'r&b', 'singer/songwriter': 'singer-songwriter', 'pop in spanish': 'latin pop' };
async function fromItunes({ akey, name }) {
  const songs = db.prepare('SELECT max(track) track FROM aplays WHERE akey = ? GROUP BY tkey ORDER BY sum(ms) DESC LIMIT 3').all(akey);
  for (const { track } of songs)
    for (const country of STORES) {
      const term = encodeURIComponent(`${name} ${String(track).replace(/\s*[([].*$/, '')}`);
      await sleep(400);
      const j = await getJSON(`https://itunes.apple.com/search?entity=song&lang=en_us&country=${country}&limit=5&term=${term}`);
      const genres = (j?.results || [])
        .filter((s) => s.artistName.toLowerCase().includes(name.toLowerCase()) && s.primaryGenreName !== 'Music')
        .map((s) => ITUNES[s.primaryGenreName.toLowerCase()] || s.primaryGenreName.toLowerCase());
      if (genres.length) return [...new Set(genres)].slice(0, 2);
    }
  return [];
}

let running = false;
async function enrichGenres(limit = 25) {
  if (running) return { busy: true };
  running = true;
  let found = 0;
  try {
    const pending = db
      .prepare(
        `SELECT a.akey, max(p.artist) name, a.spotify_id sid
        FROM artists a JOIN aplays p ON p.akey = a.akey
        WHERE p.source <> 'sample' AND (a.genres_fetched IS NULL OR (coalesce(a.genres, '[]') = '[]' AND a.genres_fetched < ?))
        GROUP BY a.akey ORDER BY sum(p.ms) DESC LIMIT ?`,
      )
      .all(Date.now() - RETRY, limit);
    const save = db.prepare('UPDATE artists SET genres = ?, genres_fetched = ? WHERE akey = ?');
    for (const a of pending) {
      try {
        let genres = await fromMusicBrainz(a);
        if (!genres.length) genres = await fromItunes(a);
        save.run(JSON.stringify(genres), Date.now(), a.akey);
        if (genres.length) found++;
      } catch (e) {
        console.error('Genres:', a.name, e.message);
      }
    }
    return { found, checked: pending.length };
  } finally {
    running = false;
  }
}

module.exports = { enrichGenres };
