// The release year of each song, for the "musical age" of Wrapped. Sources that need no key:
//  - Deezer: the song's release date, or its album's when the song itself is not found.
//  - iTunes' public search, when Deezer has neither, or when it may be a reissue (its date would be too recent).
// Only exact title and artist matches count. Anything not found is retried after 30 days.
const { db } = require('./db');
const { request } = require('./net');
const { withoutEdition } = require('./titles');

const RETRY = 30 * 86400000;
const ITUNES_WAIT = 3100; // it allows about 20 searches a minute
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const bare = (s) => withoutEdition(s || '').replace(/\s*[([].*$/, '');
const norm = (s) =>
  bare(s)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
const region = (Intl.DateTimeFormat().resolvedOptions().locale.split('-').pop() || 'US').toUpperCase();
const STORES = [...new Set([/^[A-Z]{2}$/.test(region) ? region : 'US', 'US'])];
const REISSUE = /remaster|anniversary|deluxe|greatest|best of|collection|live|versi[oó]n/i;

const yearOf = (date) => {
  const y = Number(String(date || '').slice(0, 4));
  return y > 1900 && y <= new Date().getFullYear() + 1 ? y : null;
};
async function getJSON(url) {
  const r = await request(url, { headers: { 'User-Agent': 'Sonar/1.0 (estadisticas personales)' } });
  if (!r.ok) throw new Error(`${new URL(url).hostname} answered ${r.status}`);
  const j = await r.json();
  if (j?.error?.code === 4) throw new Error('Deezer is busy');
  return j;
}

async function fromDeezer({ track, artist, album }) {
  const search = (kind, title) =>
    getJSON(`https://api.deezer.com/search/${kind}?limit=5&q=${encodeURIComponent(`artist:"${artist}" ${kind}:"${bare(title)}"`)}`);
  const match = (list, title) => list?.data?.find((x) => norm(x.artist?.name) === norm(artist) && norm(x.title) === norm(title));
  const song = match(await search('track', track), track);
  if (song) return yearOf((await getJSON(`https://api.deezer.com/track/${song.id}`)).release_date);
  const disc = album && match(await search('album', album), album);
  return disc ? yearOf((await getJSON(`https://api.deezer.com/album/${disc.id}`)).release_date) : null;
}

async function fromItunes({ track, artist }) {
  for (const country of STORES) {
    await sleep(ITUNES_WAIT);
    const term = encodeURIComponent(`${artist} ${bare(track)}`);
    const j = await getJSON(`https://itunes.apple.com/search?entity=song&country=${country}&limit=10&term=${term}`);
    const years = (j.results || [])
      .filter((x) => norm(x.trackName) === norm(track) && norm(x.artistName).includes(norm(artist)))
      .map((x) => yearOf(x.releaseDate))
      .filter(Boolean);
    if (years.length) return Math.min(...years); // the oldest edition
  }
  return null;
}

let running = false;
async function enrichYears(limit = 120) {
  if (running) return { busy: true };
  running = true;
  let found = 0;
  try {
    const pending = db
      .prepare(
        `SELECT p.tkey, max(p.track) track, max(p.album) album,
          (SELECT c.name FROM credits c WHERE c.akey = p.akey LIMIT 1) artist
        FROM plays p JOIN tracks x ON x.tkey = p.tkey
        WHERE p.source <> 'sample' AND x.year IS NULL AND coalesce(x.year_fetched, 0) < ?
        GROUP BY p.tkey ORDER BY sum(p.ms) DESC LIMIT ?`,
      )
      .all(Date.now() - RETRY, limit);
    const save = db.prepare('UPDATE tracks SET year = ?, year_fetched = ? WHERE tkey = ?');
    for (const s of pending) {
      try {
        let year = await fromDeezer(s);
        if (!year || REISSUE.test(`${s.track} ${s.album}`)) {
          const other = await fromItunes(s);
          year = year && other ? Math.min(year, other) : year || other;
        }
        save.run(year, Date.now(), s.tkey);
        if (year) found++;
      } catch {
        await sleep(5000); // busy: this song is tried again in the next pass
      }
      await sleep(200);
    }
    return { found, checked: pending.length };
  } finally {
    running = false;
  }
}

module.exports = { enrichYears };
