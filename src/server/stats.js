// Every statistic, computed in SQLite using this PC's local time.
// A "play" counts from 30 s listened (the same rule Spotify uses).
const { db, akeyOf, tkeyOf } = require('./db');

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
const dayN = (s) => Date.UTC(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10)) / DAY;
const isoLocal = (x) => `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`;

function totals(from, to) {
  return one(
    `SELECT coalesce(sum(ms),0) ms, coalesce(sum(ms>=${MIN_PLAY}),0) plays,
    count(DISTINCT tkey) tracks, (SELECT count(DISTINCT akey) FROM aplays WHERE ts >= ?1 AND ts < ?2) artists, count(DISTINCT album||'|'||akey) albums,
    count(DISTINCT date(${LOCAL()})) days FROM plays WHERE ts >= ?1 AND ts < ?2`,
    from,
    to,
  );
}

const orderBy = (by) => (by === 'plays' ? 'plays' : 'ms');

function topArtists(from, to, by, limit = 50) {
  return all(
    `SELECT max(p.artist) name, sum(p.ms) ms, sum(p.ms>=${MIN_PLAY}) plays, count(DISTINCT p.tkey) tracks, a.image, a.genres
    FROM aplays p LEFT JOIN artists a ON a.akey=p.akey WHERE p.ts >= ? AND p.ts < ?
    GROUP BY p.akey ORDER BY ${orderBy(by)} DESC LIMIT ?`,
    from,
    to,
    limit,
  ).map((r) => ({ ...r, genres: parseGenres(r.genres) }));
}

function topTracks(from, to, by, limit = 50) {
  return all(
    `SELECT max(p.track) name, max(p.artist) artist, max(p.album) album, sum(p.ms) ms, sum(p.ms>=${MIN_PLAY}) plays, max(t.image) image
    FROM plays p LEFT JOIN tracks t ON t.tkey=p.tkey WHERE p.ts >= ? AND p.ts < ?
    GROUP BY p.tkey ORDER BY ${orderBy(by)} DESC LIMIT ?`,
    from,
    to,
    limit,
  );
}

function topAlbums(from, to, by, limit = 50) {
  return all(
    `SELECT max(p.album) name, max(p.artist) artist, sum(p.ms) ms, sum(p.ms>=${MIN_PLAY}) plays, count(DISTINCT p.tkey) tracks, max(t.image) image
    FROM plays p LEFT JOIN tracks t ON t.tkey=p.tkey WHERE p.ts >= ? AND p.ts < ? AND p.album IS NOT NULL AND p.album<>''
    GROUP BY lower(p.album), p.akey ORDER BY ${orderBy(by)} DESC LIMIT ?`,
    from,
    to,
    limit,
  );
}

function topGenres(from, to, limit = 15) {
  const rows = all(
    `SELECT a.genres, sum(p.ms) ms FROM aplays p JOIN artists a ON a.akey=p.akey
    WHERE p.ts >= ? AND p.ts < ? GROUP BY p.akey`,
    from,
    to,
  );
  const m = new Map();
  let total = 0;
  for (const r of rows) {
    const g = parseGenres(r.genres);
    if (!g.length) continue;
    total += r.ms;
    for (const name of g) m.set(name, (m.get(name) || 0) + r.ms / g.length);
  }
  return [...m]
    .map(([name, ms]) => ({ name, ms, share: total ? ms / total : 0 }))
    .sort((a, b) => b.ms - a.ms)
    .slice(0, limit);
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

// Streaks of consecutive days with at least one play, over the whole history.
function streaks() {
  const days = all(`SELECT DISTINCT date(${LOCAL()}) d FROM plays WHERE ms>=${MIN_PLAY} ORDER BY d`).map((r) => r.d);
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
  const rows = all(
    `SELECT tkey, max(track) track, max(artist) artist, date(${LOCAL()}) d FROM plays
    WHERE ts >= ? AND ts < ? AND ms>=${MIN_PLAY} GROUP BY tkey, d ORDER BY tkey, d`,
    from,
    to,
  );
  const best = new Map();
  let run = null;
  for (const r of rows) {
    if (run && run.tkey === r.tkey && dayN(r.d) - dayN(run.end) === 1) {
      run.end = r.d;
      run.len++;
    } else run = { tkey: r.tkey, track: r.track, artist: r.artist, start: r.d, end: r.d, len: 1 };
    if (run.len > (best.get(r.tkey)?.len || 0)) best.set(r.tkey, { ...run });
  }
  return [...best.values()]
    .filter((x) => x.len >= 3)
    .sort((a, b) => b.len - a.len)
    .slice(0, limit);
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
  const loop = one(
    `SELECT max(track) track, max(artist) artist, date(${LOCAL()}) d, count(*) n FROM plays WHERE ts >= ? AND ts < ? AND ms>=${MIN_PLAY}
    GROUP BY tkey, d ORDER BY n DESC LIMIT 1`,
    from,
    to,
  );
  return { day, hour, loop };
}

function newArtists(from, to, limit = 12) {
  const list = all(
    `WITH f AS (SELECT akey, min(ts) first FROM aplays GROUP BY akey HAVING first >= ? AND first < ?)
    SELECT max(p.artist) name, f.first, sum(p.ms) ms, sum(p.ms>=${MIN_PLAY}) plays, a.image
    FROM f JOIN aplays p ON p.akey=f.akey AND p.ts >= ? AND p.ts < ? LEFT JOIN artists a ON a.akey=f.akey
    GROUP BY f.akey ORDER BY ms DESC`,
    from,
    to,
    from,
    to,
  );
  return { count: list.length, top: list.slice(0, limit) };
}

function overview(from, to, by = 'ms') {
  const len = to - from;
  return {
    from,
    to,
    totals: totals(from, to),
    previous: totals(from - len, from),
    topArtists: topArtists(from, to, by),
    topTracks: topTracks(from, to, by),
    topAlbums: topAlbums(from, to, by),
    topGenres: topGenres(from, to),
    series: series(from, to),
    heatmap: heatmap(from, to),
    habits: habits(from, to),
    newArtists: newArtists(from, to),
    obsessions: obsessions(from, to),
    sessions: sessions(from, to),
    peaks: peaks(from, to),
    streaks: streaks(),
  };
}

const bounds = () => one(`SELECT min(ts) first, max(ts) last, count(*) n, coalesce(sum(ms),0) ms FROM plays`);

function calendar(year) {
  const from = new Date(year, 0, 1).getTime(),
    to = new Date(year + 1, 0, 1).getTime();
  return {
    year,
    days: all(`SELECT date(${LOCAL()}) d, sum(ms) ms, sum(ms>=${MIN_PLAY}) plays FROM plays WHERE ts >= ? AND ts < ? GROUP BY d`, from, to),
    years: all(`SELECT CAST(strftime('%Y',${LOCAL()}) AS INT) y, sum(ms) ms, sum(ms>=${MIN_PLAY}) plays FROM plays GROUP BY y ORDER BY y`),
  };
}

function rankOf(col, key, table = 'plays') {
  const r = one(
    `WITH t AS (SELECT ${col} k, sum(ms) ms FROM ${table} GROUP BY ${col})
    SELECT (SELECT count(*) FROM t WHERE ms > (SELECT ms FROM t WHERE k=?)) + 1 rank, (SELECT count(*) FROM t) of`,
    key,
  );
  return r;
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
  const k = akeyOf(name);
  const base = one(
    `SELECT max(artist) name, sum(ms) ms, sum(ms>=${MIN_PLAY}) plays, min(ts) first, max(ts) last,
      count(DISTINCT tkey) tracks, count(DISTINCT date(${LOCAL()})) days FROM aplays WHERE akey=?`,
    k,
  );
  if (!base?.name) return null;
  const meta = one('SELECT image, genres FROM artists WHERE akey=?', k) || {};
  return {
    ...base,
    image: meta.image,
    genres: parseGenres(meta.genres),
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
  const perMonth = all(`SELECT strftime('%Y-%m', first/1000,'unixepoch','localtime') k, count(*) n
    FROM (SELECT min(ts) first FROM aplays GROUP BY akey) GROUP BY k ORDER BY k`);
  const forgotten = all(
    `SELECT max(p.track) name, max(p.artist) artist, sum(p.ms>=${MIN_PLAY}) plays, sum(p.ms) ms, max(p.ts) last, max(t.image) image
    FROM plays p LEFT JOIN tracks t ON t.tkey=p.tkey GROUP BY p.tkey HAVING plays >= 15 AND last < ? ORDER BY plays DESC LIMIT 20`,
    Date.now() - 120 * DAY,
  );
  const latest = all(`SELECT max(p.artist) name, min(p.ts) first, sum(p.ms) ms, a.image FROM aplays p LEFT JOIN artists a ON a.akey=p.akey
    GROUP BY p.akey ORDER BY first DESC LIMIT 20`);
  // Milestones: the Nth play and accumulated hours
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
  return { perMonth, forgotten, latest, milestones, hourMilestones };
}

function search(q) {
  const like = `%${q.toLowerCase()}%`;
  return {
    artists: all(`SELECT max(artist) name, sum(ms) ms FROM aplays WHERE akey LIKE ? GROUP BY akey ORDER BY ms DESC LIMIT 6`, like),
    tracks: all(
      `SELECT max(track) name, max(artist) artist, sum(ms) ms FROM plays WHERE lower(track) LIKE ? GROUP BY tkey ORDER BY ms DESC LIMIT 6`,
      like,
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

module.exports = { overview, bounds, calendar, artist, track, discovery, search, recent };
