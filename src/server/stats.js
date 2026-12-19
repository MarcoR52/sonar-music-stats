// Every statistic, computed in SQLite using this PC's local time.
// A "play" counts from 30 s listened (the same rule Spotify uses).
const { db, akeyOf, keyText, tkeyOf } = require('./db');

const MIN_PLAY = 30000;
const DAY = 86400000;
const LOCAL = (c = 'ts') => `${c}/1000,'unixepoch','localtime'`;
const all = (sql, ...a) => db.prepare(sql).all(...a);
const one = (sql, ...a) => db.prepare(sql).get(...a);
const parseGenres = (g) => {
  try {
    return JSON.parse(g || '[]');
  } catch {
    return [];
  }
};
// Results over the whole history (when each artist was first heard, totals for rankings) are kept in memory until a
// play or its artists change: many sections ask for them and computing them means going through every play.
const historyRev = db.prepare(`SELECT n FROM revs WHERE name = 'history'`);
const memos = new Map();
function memo(name, compute) {
  const v = historyRev.get().n;
  const kept = memos.get(name);
  if (kept?.v === v) return kept.value;
  const value = compute();
  memos.set(name, { v, value });
  return value;
}
// Every artist of the whole history: name, first play, total time.
const everyArtist = () => periodArtists(Number.MIN_SAFE_INTEGER, Number.MAX_SAFE_INTEGER);
const totalsBy = (col, table) =>
  memo(`totals:${table}:${col}`, () => new Map(all(`SELECT ${col} k, sum(ms) ms FROM ${table} GROUP BY ${col}`).map((r) => [r.k, r.ms])));

// What several parts of one section read from the same period (each artist's totals, each song's days) is computed
// once for that period, and again when anything in the data changes.
const span = db.prepare('SELECT min(ts) first, max(ts) last FROM plays');
const allRevs = db.prepare('SELECT group_concat(n) v FROM revs');
const periodMemos = new Map();
// Only the plays inside a period matter, so its ends are moved to the first and last play: "all time" asked a few
// milliseconds apart by two sections, or a month that has not ended, is the same period and the work is shared.
function forPeriod(name, from, to, compute) {
  const h = span.get();
  if (h.first != null) {
    from = Math.max(from, h.first);
    to = Math.min(to, h.last + 1);
  }
  const key = `${name}:${from}:${to}`;
  const v = allRevs.get().v;
  const kept = periodMemos.get(key);
  if (kept?.v === v) return kept.value;
  const value = compute();
  periodMemos.set(key, { v, value });
  if (periodMemos.size > 24) periodMemos.delete(periodMemos.keys().next().value);
  return value;
}
// Each artist of the period, in key order. A period that holds the whole history is the same as "everything".
function periodArtists(from, to) {
  return forPeriod('artists', from, to, () =>
    all(
      `SELECT p.akey, max(p.artist) name, min(p.ts) first, sum(p.ms) ms, sum(p.ms>=${MIN_PLAY}) plays,
        count(DISTINCT CASE WHEN p.ms>=${MIN_PLAY} THEN p.tkey END) tracks, a.image, a.genres
      FROM aplays p LEFT JOIN artists a ON a.akey=p.akey WHERE p.ts >= ? AND p.ts < ? GROUP BY p.akey`,
      from,
      to,
    ),
  );
}
// How many times each song was played each day of the period (from 30 s), by song and day. Grouped here rather than
// in SQLite, which is twice as fast: the day is the same local date SQLite's 'localtime' gives.
const maxText = (a, b) => (a == null ? b : b == null ? a : Buffer.compare(Buffer.from(a), Buffer.from(b)) >= 0 ? a : b); // as SQLite's max()
const songDays = (from, to) =>
  forPeriod('songDays', from, to, () => {
    const groups = new Map();
    for (const p of all(`SELECT tkey, track, artist, ts FROM plays WHERE ts >= ? AND ts < ? AND ms>=${MIN_PLAY}`, from, to)) {
      const d = isoLocal(new Date(p.ts));
      const k = `${p.tkey}\u0000${d}`;
      const g = groups.get(k);
      if (g) {
        g.n++;
        g.track = maxText(g.track, p.track);
        g.artist = maxText(g.artist, p.artist);
      } else groups.set(k, { tkey: p.tkey, track: p.track, artist: p.artist, d, n: 1 });
    }
    const cmp = (x, y) => (x < y ? -1 : x > y ? 1 : 0);
    return [...groups.values()].sort((a, b) => cmp(a.tkey, b.tkey) || cmp(a.d, b.d));
  });
// Most first. A tie is settled by the other measure (time or plays), then by name, so the order never changes by chance.
const byDesc = (rows, key) => {
  const other = key === 'plays' ? 'ms' : 'plays';
  return [...rows].sort((a, b) => b[key] - a[key] || b[other] - a[other] || String(a.name).localeCompare(String(b.name)));
};

const dayN = (s) => Date.UTC(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10)) / DAY;
const isoLocal = (x) => `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`;

function totals(from, to) {
  return one(
    `SELECT coalesce(sum(ms),0) ms, coalesce(sum(ms>=${MIN_PLAY}),0) plays,
    count(DISTINCT CASE WHEN ms>=${MIN_PLAY} THEN tkey END) tracks, ?3 artists, count(DISTINCT album||'|'||akey) albums,
    count(DISTINCT date(${LOCAL()})) days FROM plays WHERE ts >= ?1 AND ts < ?2`,
    from,
    to,
    periodArtists(from, to).length,
  );
}

const orderBy = (by) => (by === 'plays' ? 'plays' : 'ms');

function topArtists(from, to, by, limit = 50) {
  return byDesc(periodArtists(from, to), orderBy(by))
    .slice(0, limit)
    .map(({ akey, first, ...r }) => ({ ...r, genres: parseGenres(r.genres) }));
}

// Adds the artists of each song or album: the main one first, then the ones heard most on it. One query for all the
// rows: `keyOf` is the SQL that gives each credited play the same key as its row.
function withArtists(rows, from, to, keyOf, join = '') {
  if (!rows.length) return [];
  const found = new Map(rows.map((r) => [r.key, []]));
  const people = all(
    `SELECT ${keyOf} k, max(p.artist) name FROM aplays p ${join} WHERE p.ts >= ? AND p.ts < ? AND ${keyOf} IN (SELECT value FROM json_each(?))
    GROUP BY k, p.akey ORDER BY min(p.pos), sum(p.ms) DESC`,
    from,
    to,
    JSON.stringify(rows.map((r) => JSON.parse(r.key))),
  );
  for (const a of people) found.get(a.k)?.push(a.name);
  return rows.map(({ key, ...row }) => ({ ...row, artists: found.get(key) }));
}

// The songs, albums and main artists of a period, grouped once and sorted here for each list that needs them.
const periodTracks = (from, to) =>
  forPeriod('tracks', from, to, () =>
    all(
      `SELECT json_array(p.tkey) key, max(p.track) name, max(p.artist) artist, max(p.album) album, sum(p.ms) ms, sum(p.ms>=${MIN_PLAY}) plays, max(t.image) image
      FROM plays p LEFT JOIN tracks t ON t.tkey=p.tkey WHERE p.ts >= ? AND p.ts < ? GROUP BY p.tkey`,
      from,
      to,
    ),
  );
const periodAlbums = (from, to) =>
  forPeriod('albums', from, to, () =>
    all(
      `SELECT json_array(lower(p.album), p.akey) key, max(p.album) name, max(p.artist) artist, sum(p.ms) ms, sum(p.ms>=${MIN_PLAY}) plays, count(DISTINCT CASE WHEN p.ms>=${MIN_PLAY} THEN p.tkey END) tracks, max(t.image) image
      FROM plays p LEFT JOIN tracks t ON t.tkey=p.tkey WHERE p.ts >= ? AND p.ts < ? AND p.album IS NOT NULL AND p.album<>''
      GROUP BY lower(p.album), p.akey`,
      from,
      to,
    ),
  );
const periodMainArtists = (from, to) =>
  forPeriod('mainArtists', from, to, () =>
    all(
      `SELECT a.name, a.genres, p.akey, sum(p.ms) ms, sum(p.ms>=${MIN_PLAY}) plays, count(DISTINCT CASE WHEN p.ms>=${MIN_PLAY} THEN p.tkey END) tracks
      FROM plays p JOIN artists a ON a.akey=p.akey WHERE p.ts >= ? AND p.ts < ? GROUP BY p.akey`,
      from,
      to,
    ),
  );

function topTracks(from, to, by, limit = 50) {
  return withArtists(byDesc(periodTracks(from, to), orderBy(by)).slice(0, limit), from, to, 'json_array(p.tkey)');
}

function topAlbums(from, to, by, limit = 50) {
  const rows = byDesc(periodAlbums(from, to), orderBy(by)).slice(0, limit);
  return withArtists(rows, from, to, 'json_array(lower(p.album), m.akey)', 'JOIN plays m ON m.id = p.id');
}

// A play counts for every genre of its main artist, so the genres of a period can add up to more than its total.
function topGenres(from, to, by, limit = 50) {
  const rows = byDesc(periodMainArtists(from, to), 'ms');
  const m = new Map();
  for (const r of rows)
    for (const name of parseGenres(r.genres)) {
      const g = m.get(name) || { name, ms: 0, plays: 0, tracks: 0, artists: [] };
      g.ms += r.ms;
      g.plays += r.plays;
      g.tracks += r.tracks;
      if (g.artists.length < 3) g.artists.push(r.name); // rows come most-played first
      m.set(name, g);
    }
  const key = orderBy(by);
  return [...m.values()].sort((a, b) => b[key] - a[key]).slice(0, limit);
}

// Time series with gaps filled with zeros. Day, week or month depending on the length of the period.
function series(from, to) {
  const span = to - from;
  const unit = span <= 92 * DAY ? 'day' : span <= 730 * DAY ? 'week' : 'month';
  const key =
    unit === 'day' ? `date(${LOCAL()})` : unit === 'week' ? `date(${LOCAL()},'-6 days','weekday 1')` : `strftime('%Y-%m',${LOCAL()})`;
  const rows = all(`SELECT ${key} k, sum(ms) ms, sum(ms>=${MIN_PLAY}) plays FROM plays WHERE ts >= ? AND ts < ? GROUP BY k`, from, to);
  const map = new Map(rows.map((r) => [r.k, r]));
  const out = [],
    d = new Date(from);
  d.setHours(0, 0, 0, 0);
  if (unit === 'week') d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  if (unit === 'month') d.setDate(1);
  while (d.getTime() < to && out.length < 2000) {
    const k = unit === 'month' ? isoLocal(d).slice(0, 7) : isoLocal(d);
    out.push({ k, ms: map.get(k)?.ms || 0, plays: map.get(k)?.plays || 0 });
    if (unit === 'day') d.setDate(d.getDate() + 1);
    else if (unit === 'week') d.setDate(d.getDate() + 7);
    else d.setMonth(d.getMonth() + 1);
  }
  return { unit, points: out };
}

function heatmap(from, to) {
  const rows = all(
    `SELECT CAST(strftime('%w',${LOCAL()}) AS INT) dow, CAST(strftime('%H',${LOCAL()}) AS INT) h, sum(ms) ms
    FROM plays WHERE ts >= ? AND ts < ? GROUP BY dow, h`,
    from,
    to,
  );
  const grid = Array.from({ length: 7 }, () => Array(24).fill(0));
  for (const r of rows) grid[(r.dow + 6) % 7][r.h] = r.ms; // lunes primero
  return grid;
}

function habits(from, to) {
  const b = one(
    `SELECT
      avg(CASE WHEN skipped IS NOT NULL THEN (skipped=1 OR ms<${MIN_PLAY}) END) skipRate,
      avg(shuffle) shuffleRate, avg(offline) offlineRate, count(*) n
    FROM plays WHERE ts >= ? AND ts < ?`,
    from,
    to,
  );
  const platforms = all(
    // ListenBrainz does not say which device played a song: those plays are grouped as "other devices".
    `SELECT coalesce(platform, CASE WHEN source = 'listenbrainz' THEN 'elsewhere' END) name, sum(ms) ms
     FROM plays WHERE ts >= ? AND ts < ? AND (platform IS NOT NULL OR source = 'listenbrainz') GROUP BY name ORDER BY ms DESC`,
    from,
    to,
  );
  const sources = all(`SELECT source name, count(*) n FROM plays WHERE ts >= ? AND ts < ? GROUP BY source`, from, to);
  const lengths = one(`SELECT avg(CASE WHEN ms>=${MIN_PLAY} THEN ms END) avgMs FROM plays WHERE ts >= ? AND ts < ?`, from, to);
  return { ...b, ...lengths, platforms, sources };
}

// Streaks of consecutive days with at least one play, over the whole history unless a period is given.
function streaks(from = 0, to = Number.MAX_SAFE_INTEGER) {
  const days = all(`SELECT DISTINCT date(${LOCAL()}) d FROM plays WHERE ms>=${MIN_PLAY} AND ts >= ? AND ts < ? ORDER BY d`, from, to).map(
    (r) => r.d,
  );
  let best = { len: 0 },
    cur = null;
  for (const d of days) {
    if (cur && dayN(d) - dayN(cur.end) === 1) {
      cur.end = d;
      cur.len++;
    } else cur = { start: d, end: d, len: 1 };
    if (cur.len > best.len) best = { ...cur };
  }
  const today = dayN(isoLocal(new Date()));
  const current = cur && today - dayN(cur.end) <= 1 ? cur : { len: 0 };
  return { current, best, activeDays: days.length };
}

// Longest run of consecutive days playing the same song.
function obsessions(from, to, limit = 8) {
  const rows = songDays(from, to);
  const best = new Map();
  let run = null;
  for (const r of rows) {
    if (run && run.tkey === r.tkey && dayN(r.d) - dayN(run.end) === 1) {
      run.end = r.d;
      run.len++;
      run.plays += r.n;
    } else run = { tkey: r.tkey, track: r.track, artist: r.artist, start: r.d, end: r.d, len: 1, plays: r.n };
    if (run.len > (best.get(r.tkey)?.len || 0)) best.set(r.tkey, { ...run });
  }
  return [...best.values()]
    .filter((x) => x.len >= 3)
    .sort((a, b) => b.len - a.len || b.plays - a.plays)
    .slice(0, limit)
    .map((x) => ({ ...x, image: one('SELECT image FROM tracks WHERE tkey = ?', x.tkey)?.image || null }));
}

function sessions(from, to) {
  const rows = all(`SELECT ts, ms FROM plays WHERE ts >= ? AND ts < ? ORDER BY ts`, from, to);
  const GAP = 15 * 60000;
  let best = null,
    cur = null,
    count = 0;
  for (const r of rows) {
    if (cur && r.ts - cur.end <= GAP) {
      cur.end = Math.max(cur.end, r.ts + r.ms);
      cur.n++;
    } else {
      cur = { start: r.ts, end: r.ts + r.ms, n: 1 };
      count++;
    }
    if (!best || cur.end - cur.start > best.end - best.start) best = { ...cur };
  }
  return { count, longest: best ? { start: best.start, ms: best.end - best.start, tracks: best.n } : null };
}

function peaks(from, to) {
  const day = one(
    `SELECT date(${LOCAL()}) d, sum(ms) ms, sum(ms>=${MIN_PLAY}) plays FROM plays WHERE ts >= ? AND ts < ? GROUP BY d ORDER BY ms DESC LIMIT 1`,
    from,
    to,
  );
  const hour = one(
    `SELECT CAST(strftime('%H',${LOCAL()}) AS INT) h, sum(ms) ms FROM plays WHERE ts >= ? AND ts < ? GROUP BY h ORDER BY ms DESC LIMIT 1`,
    from,
    to,
  );
  // the song played most times in one day; on a tie, the earliest day
  let loop;
  for (const r of songDays(from, to)) if (!loop || r.n > loop.n || (r.n === loop.n && r.d < loop.d)) loop = r;
  loop = loop && { track: loop.track, artist: loop.artist, d: loop.d, n: loop.n };
  return { day, hour, loop };
}

function newArtists(from, to, limit = 12) {
  const first = new Map(
    everyArtist()
      .filter((a) => a.first >= from && a.first < to)
      .map((a) => [a.akey, a.first]),
  );
  const list = byDesc(
    periodArtists(from, to).filter((a) => first.has(a.akey)),
    'ms',
  ).map((a) => ({ name: a.name, first: first.get(a.akey), ms: a.ms, plays: a.plays, image: a.image }));
  return { count: list.length, top: list.slice(0, limit) };
}

const PARTS = {
  totals,
  previous: (from, to) => totals(from - (to - from), from),
  topArtists,
  topTracks,
  topAlbums,
  topGenres,
  series,
  heatmap,
  habits,
  newArtists: (from, to) => newArtists(from, to),
  obsessions: (from, to) => obsessions(from, to),
  sessions,
  peaks,
  streaks: () => streaks(),
};
// The statistics of a period: all of them, or just the `only` ones a section needs.
function overview(from, to, by = 'ms', only = Object.keys(PARTS)) {
  const out = { from, to };
  for (const k of only) if (Object.hasOwn(PARTS, k)) out[k] = PARTS[k](from, to, by);
  return out;
}

// Musical age, as a game: the five release years heard most are taken as "the music of when you were 18".
// Only when the year of at least half of the plays is known.
function musicalAge(from, to) {
  const rows = all(
    `SELECT t.year y, count(*) n FROM plays p LEFT JOIN tracks t ON t.tkey = p.tkey
    WHERE p.ts >= ? AND p.ts < ? AND p.ms >= ${MIN_PLAY} GROUP BY t.year`,
    from,
    to,
  );
  const years = new Map(rows.filter((r) => r.y).map((r) => [r.y, r.n]));
  const known = [...years.values()].reduce((a, b) => a + b, 0);
  if (!known || known * 2 < rows.reduce((a, r) => a + r.n, 0)) return null;
  let best = null;
  for (let end = Math.min(...years.keys()); end <= Math.max(...years.keys()); end++) {
    let n = 0;
    for (let y = end - 4; y <= end; y++) n += years.get(y) || 0;
    if (!best || n >= best.n) best = { n, from: end - 4, to: end }; // a tie goes to the most recent
  }
  return { age: 18 + new Date().getFullYear() - (best.to - 2), from: best.from, to: best.to, share: best.n / known, years: [...years] };
}

// Songs of a period that meet a condition, most heard first.
function songsWhere(from, to, where, value, limit) {
  return all(
    `SELECT max(p.track) name, sum(p.ms) ms, sum(p.ms>=${MIN_PLAY}) plays, max(t.image) image FROM plays p LEFT JOIN tracks t ON t.tkey = p.tkey
    WHERE p.ts >= ? AND p.ts < ? AND ${where} GROUP BY p.tkey ORDER BY plays DESC, ms DESC LIMIT ?`,
    from,
    to,
    value,
    limit,
  );
}

// Everything the Wrapped story tells about a period.
function wrapped(from, to) {
  const o = overview(from, to, 'ms', ['totals', 'newArtists', 'peaks']);
  const genres = topGenres(from, to, 'ms', Infinity);
  const artists = topArtists(from, to, 'ms', 40);
  const tracks = topTracks(from, to, 'plays', 60)
    .sort((a, b) => b.plays - a.plays || b.ms - a.ms)
    .slice(0, 30);
  const hours = Array(24).fill(0);
  for (const day of heatmap(from, to)) day.forEach((ms, h) => (hours[h] += ms));
  const song = tracks[0]
    ? one(
        `SELECT min(ts) first, count(DISTINCT date(${LOCAL()})) days FROM plays WHERE ts >= ? AND ts < ? AND tkey = ?`,
        from,
        to,
        tkeyOf(tracks[0].name, tracks[0].artists[0]),
      )
    : null;
  return {
    ...o,
    newArtists: o.newArtists.count,
    genres: { count: genres.length, top: genres.slice(0, 12) },
    artists,
    tracks,
    albums: topAlbums(from, to, 'ms', 24),
    song,
    // the songs heard most of the number one artist, and on the day with the most music
    artistTracks: artists[0]
      ? songsWhere(from, to, 'p.id IN (SELECT play_id FROM credits WHERE akey = ?)', akeyOf(artists[0].name), 4)
      : [],
    dayTracks: o.peaks.day ? songsWhere(from, to, `date(${LOCAL('p.ts')}) = ?`, o.peaks.day.d, 4) : [],
    hours,
    streak: streaks(from, to).best,
    age: musicalAge(from, to),
  };
}

const bounds = () => one(`SELECT min(ts) first, max(ts) last, count(*) n, coalesce(sum(ms),0) ms FROM plays`);

function calendar(year) {
  const from = new Date(year, 0, 1).getTime(),
    to = new Date(year + 1, 0, 1).getTime();
  return {
    year,
    days: all(`SELECT date(${LOCAL()}) d, sum(ms) ms, sum(ms>=${MIN_PLAY}) plays FROM plays WHERE ts >= ? AND ts < ? GROUP BY d`, from, to),
    // the same for every year asked: computed once until the history changes
    years: memo('years', () =>
      all(`SELECT CAST(strftime('%Y',${LOCAL()}) AS INT) y, sum(ms) ms, sum(ms>=${MIN_PLAY}) plays FROM plays GROUP BY y ORDER BY y`),
    ),
  };
}

function rankOf(col, key, table = 'plays') {
  const t = totalsBy(col, table);
  const mine = t.get(key);
  let above = 0;
  if (mine != null) for (const ms of t.values()) if (ms > mine) above++;
  return { rank: above + 1, of: t.size };
}

function monthly(where, key, table = 'plays') {
  const b = bounds();
  if (!b.first) return [];
  const rows = all(
    `SELECT strftime('%Y-%m',${LOCAL()}) k, sum(ms) ms, sum(ms>=${MIN_PLAY}) plays FROM ${table} WHERE ${where}=? GROUP BY k`,
    key,
  );
  const map = new Map(rows.map((r) => [r.k, r]));
  const d = new Date(b.first);
  d.setDate(1);
  const out = [];
  while (d.getTime() <= b.last) {
    const k = isoLocal(d).slice(0, 7);
    out.push({ k, ms: map.get(k)?.ms || 0, plays: map.get(k)?.plays || 0 });
    d.setMonth(d.getMonth() + 1);
  }
  return out;
}

function hourly(where, key, table = 'plays') {
  const out = Array(24).fill(0);
  for (const r of all(`SELECT CAST(strftime('%H',${LOCAL()}) AS INT) h, sum(ms) ms FROM ${table} WHERE ${where}=? GROUP BY h`, key))
    out[r.h] = r.ms;
  return out;
}

function artist(name) {
  // Links from a collaboration carry its full credit ("Korashe, Kfé"): open its main artist.
  const exact = akeyOf(name);
  const k = one('SELECT 1 FROM credits WHERE akey = ? LIMIT 1', exact)
    ? exact
    : one('SELECT akey FROM plays WHERE lower(artist) = lower(?) LIMIT 1', name)?.akey || exact;
  const base = one(
    `SELECT max(artist) name, sum(ms) ms, sum(ms>=${MIN_PLAY}) plays, min(ts) first, max(ts) last,
      count(DISTINCT CASE WHEN ms>=${MIN_PLAY} THEN tkey END) tracks, count(DISTINCT date(${LOCAL()})) days FROM aplays WHERE akey=?`,
    k,
  );
  if (!base?.name) return null;
  const meta = one('SELECT image, genres, genres_manual manual FROM artists WHERE akey=?', k) || {};
  return {
    ...base,
    image: meta.image,
    genres: parseGenres(meta.genres),
    genresManual: !!meta.manual,
    ...rankOf('akey', k, 'aplays'),
    topTracks: all(
      `SELECT max(p.track) name, max(p.credit) artist, sum(p.ms) ms, sum(p.ms>=${MIN_PLAY}) plays, min(p.ts) first, max(t.image) image
      FROM aplays p LEFT JOIN tracks t ON t.tkey=p.tkey WHERE p.akey=? GROUP BY p.tkey ORDER BY ms DESC LIMIT 25`,
      k,
    ),
    albums: all(
      `SELECT max(album) name, sum(ms) ms, sum(ms>=${MIN_PLAY}) plays FROM aplays WHERE akey=? AND album IS NOT NULL GROUP BY lower(album) ORDER BY ms DESC LIMIT 10`,
      k,
    ),
    monthly: monthly('akey', k, 'aplays'),
    hours: hourly('akey', k, 'aplays'),
  };
}

function track(name, art) {
  // Links carry the full credit ("Korashe, Kfé"): look up the song's real key.
  const k =
    one('SELECT tkey FROM plays WHERE lower(track)=lower(?) AND lower(artist)=lower(?) LIMIT 1', name, art)?.tkey || tkeyOf(name, art);
  const base = one(
    `SELECT max(track) name, max(artist) artist, max(album) album, sum(ms) ms, sum(ms>=${MIN_PLAY}) plays,
      min(ts) first, max(ts) last, count(DISTINCT date(${LOCAL()})) days, avg(ms<${MIN_PLAY}) skipRate FROM plays WHERE tkey=?`,
    k,
  );
  if (!base?.name) return null;
  const meta = one('SELECT image, uri, duration FROM tracks WHERE tkey=?', k) || {};
  return {
    ...base,
    ...meta,
    ...rankOf('tkey', k),
    monthly: monthly('tkey', k),
    hours: hourly('tkey', k),
    maxDay: one(`SELECT date(${LOCAL()}) d, count(*) n FROM plays WHERE tkey=? AND ms>=${MIN_PLAY} GROUP BY d ORDER BY n DESC LIMIT 1`, k),
  };
}

function discovery() {
  const artists = everyArtist();
  const perMonth = all(
    `SELECT strftime('%Y-%m', value/1000,'unixepoch','localtime') k, count(*) n FROM json_each(?) GROUP BY k ORDER BY k`,
    JSON.stringify(artists.map((a) => a.first)),
  );
  const forgotten = all(
    `SELECT max(p.track) name, max(p.artist) artist, sum(p.ms>=${MIN_PLAY}) plays, sum(p.ms) ms, max(p.ts) last, max(t.image) image
    FROM plays p LEFT JOIN tracks t ON t.tkey=p.tkey GROUP BY p.tkey HAVING plays >= 15 AND last < ? ORDER BY plays DESC LIMIT 20`,
    Date.now() - 120 * DAY,
  );
  const image = db.prepare('SELECT image FROM artists WHERE akey = ?');
  const latest = [...artists]
    .sort((a, b) => b.first - a.first)
    .slice(0, 20)
    .map((a) => ({ name: a.name, first: a.first, ms: a.ms, image: image.get(a.akey)?.image ?? null }));
  // Milestones: the Nth play and accumulated hours
  const { milestones, hourMilestones } = memo('milestones', () => {
    const counts = all(`SELECT ts FROM plays WHERE ms>=${MIN_PLAY} ORDER BY ts`).map((r) => r.ts);
    const milestones = [100, 1000, 5000, 10000, 25000, 50000, 100000, 250000, 500000]
      .filter((n) => counts.length >= n)
      .map((n) => ({ n, ts: counts[n - 1] }));
    const hourMilestones = [];
    const marks = [10, 100, 500, 1000, 2500, 5000, 10000, 25000];
    let acc = 0,
      i = 0;
    for (const r of all(`SELECT ts, ms FROM plays ORDER BY ts`)) {
      acc += r.ms;
      while (i < marks.length && acc >= marks[i] * 3600000) hourMilestones.push({ h: marks[i++], ts: r.ts });
    }
    return { milestones, hourMilestones };
  });
  return { perMonth, forgotten, latest, milestones, hourMilestones };
}

function search(q) {
  const like = `%${keyText(q)}%`;
  return {
    artists: all(`SELECT max(artist) name, sum(ms) ms FROM aplays WHERE akey LIKE ? GROUP BY akey ORDER BY ms DESC LIMIT 6`, like),
    tracks: all(
      `SELECT max(track) name, max(artist) artist, sum(ms) ms FROM plays WHERE tkey LIKE ? GROUP BY tkey ORDER BY ms DESC LIMIT 6`,
      `${like}|%`, // the title is the first part of the key
    ),
  };
}

// Every play in a period, newest first, with where it came from. `before` pages through long periods.
function recent(from, to, limit = 200, before = null) {
  return all(
    `SELECT p.ts, p.ms, p.track, p.artist, p.album, p.skipped, p.platform, p.source, coalesce(p.origin, p.source) origin, t.image
     FROM plays p LEFT JOIN tracks t ON t.tkey = p.tkey
     WHERE p.ts >= ? AND p.ts < ? AND p.ts < ? ORDER BY p.ts DESC LIMIT ?`,
    from,
    to,
    before ?? to,
    Math.min(1000, limit),
  );
}

// The history by days, newest first: the totals of each day and its latest songs. `before` is a day (YYYY-MM-DD).
function history(from, to, { days = 7, perDay = 10, before = null } = {}) {
  return all(
    `SELECT date(${LOCAL()}) day, count(*) n, sum(ms) ms, sum(ms>=${MIN_PLAY}) plays, min(ts) first, max(ts) last
    FROM plays WHERE ts >= ? AND ts < ? GROUP BY day HAVING day < ? ORDER BY day DESC LIMIT ?`,
    from,
    to,
    before ?? '9999',
    days,
  ).map((d) => ({ ...d, rows: recent(d.first, d.last + 1, perDay) }));
}

module.exports = { overview, bounds, calendar, artist, track, discovery, search, recent, history, wrapped, musicalAge };
