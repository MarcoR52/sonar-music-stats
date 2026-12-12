// Artist genres from public services that need no key:
//  - MusicBrainz (community genres), finding the artist by Spotify id, or by name when the match is unambiguous.
//  - Wikidata (the data behind Wikipedia), by Spotify id, when MusicBrainz has none.
//  - iTunes and Deezer, with the categories that repeat most in the artist's songs and records, when neither has any.
//  - Above all of them, what the user writes in the artist's page.
// Most-played artists first, in small batches. Artists without genres are looked up again after 30 days.
const { db, akeyOf, kvGet, kvSet } = require('./db');
const { request } = require('./net');

const RETRY = 30 * 86400000;
const PER_ARTIST = 3;
const MB = 'https://musicbrainz.org/ws/2';
const HEADERS = { 'User-Agent': 'Sonar/1.1 ( https://github.com/MarcoR52/sonar-music-stats )' };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const same = (a, b) => String(a).trim().toLowerCase() === String(b).trim().toLowerCase();

if (!db.prepare("SELECT 1 FROM pragma_table_info('artists') WHERE name='genres_fetched'").get())
  db.exec('ALTER TABLE artists ADD COLUMN genres_fetched INTEGER');
// Looked up with an older method: once more. The old ones stay until then.
const METHOD = '3';
if (kvGet('genres_method') !== METHOD) {
  db.exec('UPDATE artists SET genres_fetched = NULL');
  kvSet('genres_method', METHOD);
}

// null = "not there"; throws when the service is busy, so the artist is tried again in the next pass.
async function getJSON(url) {
  const r = await request(url, { headers: HEADERS });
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
// "trap music" → "trap", "hip-hop" → "hip hop", "contemporary R&B" → "contemporary r&b"
const WIKI = {
  urbano: 'latin urban',
  'hip-hop': 'hip hop',
  'rhythm and blues': 'r&b',
  'contemporary folk': 'folk',
  'traditional folk': 'folk',
};
function wikiGenres(labels) {
  const names = labels.map((l) => l.toLowerCase().replace(/ music$/, ''));
  // they come in no order: the broad ones go last
  const list = [...new Set(names.map((n) => WIKI[n] || n))].sort((a, b) => (a in BROAD) - (b in BROAD));
  return mostRepeated([list.slice(0, 8)]);
}
// Q188451 = music genre: soundtracks of games and films are there too, with theirs.
async function fromWikidata({ sid }) {
  if (!/^[A-Za-z0-9]+$/.test(sid || '')) return [];
  const query = `SELECT DISTINCT ?l WHERE { ?a wdt:P1902 "${sid}"; wdt:P136 ?g. ?g wdt:P31 wd:Q188451; rdfs:label ?l. FILTER(LANG(?l) = "en") }`;
  const j = await getJSON(`https://query.wikidata.org/sparql?format=json&query=${encodeURIComponent(query)}`);
  return wikiGenres((j?.results?.bindings || []).map((b) => b.l.value));
}

// The shops' own categories, in the names used by MusicBrainz. Null: it says nothing about the music.
const SHOP = {
  music: null,
  soundtrack: null,
  'hip-hop/rap': 'hip hop',
  'r&b/soul': 'r&b',
  'singer/songwriter': 'singer-songwriter',
  'pop in spanish': 'latin pop',
  'pop latino': 'latin pop',
  'urbano latino': 'latin urban',
  'rock y alternativo': 'latin alternative',
  worldbeat: 'world music',
  worldwide: 'world music',
};
// Deezer translates its names: the ids are always the same.
const DEEZER = {
  132: 'pop',
  116: 'hip hop',
  122: 'reggaeton',
  152: 'rock',
  113: 'dance',
  165: 'r&b',
  85: 'alternative',
  106: 'electronic',
  466: 'folk',
  144: 'reggae',
  129: 'jazz',
  84: 'country',
  98: 'classical',
  464: 'metal',
  169: 'soul',
  153: 'blues',
  197: 'latin',
};
// Broad names are dropped when a narrower one of the same family is there.
const BROAD = { pop: / pop$/, latin: /^latin |reggaeton/, alternative: /^(alternative|indie|latin alternative)./ };
const credited = (text, name) =>
  String(text)
    .split(/,|&| x | feat\.? | con /i)
    .some((a) => same(a.trim(), name)) || same(text, name);

// What repeats most: each source votes with the share that each genre has in it.
function mostRepeated(sources) {
  const votes = new Map();
  for (const list of sources) for (const g of list) votes.set(g, (votes.get(g) || 0) + 1 / list.length);
  const total = [...votes.values()].reduce((a, b) => a + b, 0);
  const names = [...votes.keys()];
  return [...votes]
    .filter(([g, v]) => v / total >= 0.1 && !(BROAD[g] && names.some((o) => o !== g && BROAD[g].test(o) && votes.get(o) / total >= 0.1)))
    .sort((a, b) => b[1] - a[1])
    .slice(0, PER_ARTIST)
    .map(([g]) => g);
}

// For artists that MusicBrainz does not know: the category of many of their songs and records in the shops. The search
// starts from songs the user has played, so another artist with the same name is not taken for them.
async function fromShops({ akey, name }) {
  const songs = db.prepare('SELECT max(track) track FROM aplays WHERE akey = ? GROUP BY tkey ORDER BY sum(ms) DESC LIMIT 5').all(akey);
  const itunes = new Map(); // song id → genre
  let artist = null;
  const add = (list) => {
    for (const s of list || [])
      if (s.trackId && credited(s.artistName, name)) {
        const g = s.primaryGenreName.toLowerCase();
        if (!itunes.has(s.trackId)) itunes.set(s.trackId, g in SHOP ? SHOP[g] : g);
        if (same(s.artistName, name)) artist = { id: s.artistId };
      }
  };
  for (const { track } of songs)
    for (const country of STORES) {
      const term = encodeURIComponent(`${name} ${String(track).replace(/\s*[([].*$/, '')}`);
      await sleep(400);
      add((await getJSON(`https://itunes.apple.com/search?entity=song&lang=en_us&country=${country}&limit=10&term=${term}`))?.results);
    }
  // Known only through collaborations: their own page, when nobody else has that name.
  if (!artist)
    for (const country of STORES) {
      await sleep(400);
      const q = encodeURIComponent(name);
      const found = (await getJSON(`https://itunes.apple.com/search?entity=musicArtist&lang=en_us&country=${country}&limit=10&term=${q}`))
        ?.results;
      const exact = (found || []).filter((a) => same(a.artistName, name));
      if (exact.length === 1) artist = { id: exact[0].artistId };
    }
  if (artist)
    for (const country of STORES) {
      await sleep(400);
      add((await getJSON(`https://itunes.apple.com/lookup?id=${artist.id}&entity=song&lang=en_us&country=${country}&limit=40`))?.results);
    }
  const deezer = [];
  let page = null;
  for (const { track } of songs.slice(0, 3)) {
    const q = encodeURIComponent(`artist:"${name}" track:"${String(track).replace(/\s*[([].*$/, '')}"`);
    page ??= (await getJSON(`https://api.deezer.com/search/track?limit=5&q=${q}`))?.data?.find((s) => same(s.artist.name, name))?.artist.id;
  }
  if (!page) {
    const found = (await getJSON(`https://api.deezer.com/search/artist?limit=10&q=${encodeURIComponent(name)}`))?.data || [];
    const exact = found.filter((a) => same(a.name, name));
    if (exact.length === 1) page = exact[0].id;
  }
  const albums = page ? (await getJSON(`https://api.deezer.com/artist/${page}/albums?limit=15`))?.data || [] : [];
  for (const { id } of albums) {
    await sleep(120);
    for (const g of (await getJSON(`https://api.deezer.com/album/${id}`))?.genres?.data || []) deezer.push(DEEZER[g.id]);
  }
  return mostRepeated([[...itunes.values()].filter(Boolean), deezer.filter(Boolean)].filter((l) => l.length));
}

let running = false;
async function enrichGenres(limit = 25) {
  if (running) return { busy: true };
  running = true;
  let found = 0;
  try {
    const pending = db
      .prepare(
        `SELECT a.akey, max(p.artist) name, a.spotify_id sid, a.genres
        FROM artists a JOIN aplays p ON p.akey = a.akey
        WHERE p.source <> 'sample' AND a.genres_manual = 0 AND (a.genres_fetched IS NULL OR (coalesce(a.genres, '[]') = '[]' AND a.genres_fetched < ?))
        GROUP BY a.akey ORDER BY sum(p.ms) DESC LIMIT ?`,
      )
      .all(Date.now() - RETRY, limit);
    const save = db.prepare('UPDATE artists SET genres = ?, genres_fetched = ? WHERE akey = ? AND genres_manual = 0');
    for (const a of pending) {
      try {
        let genres = await fromMusicBrainz(a);
        if (!genres.length) genres = await fromWikidata(a);
        if (!genres.length) genres = await fromShops(a);
        if (!genres.length) genres = JSON.parse(a.genres || '[]'); // what was known is better than nothing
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

// The user's own genres for an artist, or null to go back to the automatic ones.
function setGenres(name, genres) {
  const akey = akeyOf(name);
  if (!db.prepare('SELECT 1 FROM credits WHERE akey = ? LIMIT 1').get(akey)) throw new Error('Unknown artist.');
  db.prepare('INSERT OR IGNORE INTO artists(akey, name) VALUES (?, ?)').run(akey, name);
  if (!Array.isArray(genres)) {
    db.prepare('UPDATE artists SET genres_manual = 0, genres_fetched = NULL WHERE akey = ?').run(akey);
    return null;
  }
  const clean = [...new Set(genres.map((g) => String(g).trim().toLowerCase().replace(/\s+/g, ' ').slice(0, 40)).filter(Boolean))].slice(
    0,
    5,
  );
  db.prepare('UPDATE artists SET genres = ?, genres_manual = 1 WHERE akey = ?').run(JSON.stringify(clean), akey);
  return clean;
}
// Suggestions while writing: the genres already in use, and some common ones.
const COMMON =
  'afrobeats,alternative pop,alternative r&b,ambient,art pop,bachata,bedroom pop,cumbia,dance,dembow,drill,drum and bass,dubstep,electronic,electropop,experimental,flamenco,folk,funk,hip hop,house,hyperpop,indie pop,indie rock,jazz,k-pop,latin pop,latin urban,metal,neoperreo,pop,punk,r&b,reggaeton,rock,singer-songwriter,soul,synth-pop,techno,trap,uk garage'.split(
    ',',
  );
function knownGenres() {
  const used = db.prepare("SELECT DISTINCT value g FROM artists, json_each(coalesce(artists.genres, '[]'))").all();
  return [...new Set([...used.map((r) => r.g), ...COMMON])].sort();
}

module.exports = { enrichGenres, setGenres, knownGenres, mostRepeated, wikiGenres, fromWikidata };
