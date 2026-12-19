// Sonar's internal API. The desktop app serves it through its own `sonar://` protocol: no network port is opened.
const { db, DATA_DIR, snapshot } = require('./db');
const stats = require('./stats');
const { importExport, parseExport } = require('./importer');
const catchup = require('./catchup');
const cache = require('./cache');
const listenbrainz = require('./listenbrainz');
const images = require('./images');
const { enrichGenres, setGenres, knownGenres } = require('./genres');
const { enrichYears } = require('./years');
const pcwatch = require('./pcwatch');
const settings = require('./settings');

const SYNC_EVERY = 10 * 60000;
const num = (v, d) => (v == null || v === '' ? d : Number(v));

const routes = {
  'GET /api/status': () => ({
    ...listenbrainz.status(),
    ...pcwatch.status(),
    bounds: stats.bounds(),
    rev: db.prepare('SELECT total_changes() n').get().n, // grows with every write: same number, same statistics
    log: db.prepare('SELECT * FROM sync_log ORDER BY id DESC LIMIT 15').all(),
    work: catchup.progress(),
  }),
  'GET /api/overview': (q) =>
    stats.overview(num(q.get('from'), 0), num(q.get('to'), Date.now() + 1), q.get('by') || 'ms', q.get('only')?.split(',')),
  'GET /api/wrapped': (q) => stats.wrapped(num(q.get('from'), 0), num(q.get('to'), Date.now() + 1)),
  'GET /api/calendar': (q) => stats.calendar(num(q.get('year'), new Date().getFullYear())),
  'GET /api/artist': (q) => stats.artist(q.get('name') || ''),
  'GET /api/genres': () => knownGenres(),
  'POST /api/genres': async (q, body) => {
    const { name, genres } = JSON.parse(await body());
    const saved = setGenres(String(name || ''), genres);
    if (!saved) enrichGenres().catch(() => {}); // back to automatic: looked up again
    return { genres: saved };
  },
  'GET /api/track': (q) => stats.track(q.get('name') || '', q.get('artist') || ''),
  'GET /api/discovery': () => stats.discovery(),
  'GET /api/recent': (q) =>
    stats.recent(
      num(q.get('from'), 0),
      num(q.get('to'), Date.now() + 1),
      num(q.get('limit'), 200),
      q.get('before') ? Number(q.get('before')) : null,
    ),
  'GET /api/history': (q) =>
    stats.history(num(q.get('from'), 0), num(q.get('to'), Date.now() + 1), { days: num(q.get('days'), 7), before: q.get('before') }),
  'GET /api/search': (q) => stats.search(q.get('q') || ''),
  'GET /api/settings': () => settings.publicSettings(),
  'POST /api/settings': async (q, body) => {
    const s = settings.update(JSON.parse((await body()) || '{}'));
    return s;
  },
  'POST /api/sync': async () => {
    await listenbrainz.nudgeLastfm({ force: true }).catch(() => {});
    return listenbrainz.sync();
  },
  'POST /api/import': async (q, body) => {
    const r = importExport(parseExport(await body()), q.get('name') || 'export');
    catchup.run(); // covers, photos, genres and years for everything new, with its progress on screen
    return r;
  },
};

// Returns { status, body } with a JSON-serialisable body.
// Statistics that only read the history are kept (see cache.js).
const CACHED = new Set(['/api/overview', '/api/wrapped', '/api/calendar', '/api/artist', '/api/track', '/api/discovery', '/api/genres']);

async function handle(method, url, body) {
  const route = routes[`${method} ${url.pathname}`];
  if (!route) return { status: 404, body: { error: 'Not found' } };
  try {
    cache.touch();
    if (method !== 'GET') cache.clear(); // the user changed something: nothing kept may be shown
    const out =
      method === 'GET' && CACHED.has(url.pathname)
        ? cache.get(url.pathname, url.searchParams, () => routes[`GET ${url.pathname}`](url.searchParams))
        : await route(url.searchParams, body);
    return out == null ? { status: 404, body: { error: 'Not found' } } : { status: 200, body: out };
  } catch (e) {
    console.error(e);
    return { status: e.code ? 400 : 500, body: { error: e.message, code: e.code } };
  }
}

// Background work: live capture on this PC, plus ListenBrainz and artwork every 10 minutes.
let timer = null;
function startBackground() {
  if (timer) return;
  // A song just played on this PC gets its cover and artist photo right away, not at the next 10-minute pass.
  pcwatch.setOnSaved(() =>
    setTimeout(
      () =>
        images
          .enrich({ tracks: 5, artists: 5 })
          .then(() => enrichGenres(3))
          .catch(() => {}),
      2000,
    ),
  );
  pcwatch.start();
  const tick = () =>
    listenbrainz
      .nudgeLastfm()
      .then((n) => {
        if (n.ok) setTimeout(() => listenbrainz.sync().catch(() => {}), 4 * 60000);
      })
      .catch((e) => console.error('Last.fm nudge:', e.message))
      .then(() => listenbrainz.sync())
      .then(() => images.enrich())
      .then(() => enrichGenres())
      .then(() => enrichYears())
      .catch((e) => console.error(e));
  // what an import or an earlier session left without artwork or genres is completed now, not 150 songs every 10 minutes
  tick().then(() => catchup.run());
  cache.warm((path, params) => routes[`GET ${path}`](params));
  timer = setInterval(tick, SYNC_EVERY);
}

// Only artwork that Sonar itself found can be requested through it (see /art in main.js).
const knownArt = (url) =>
  /^https:\/\//.test(url) &&
  !!db.prepare('SELECT 1 FROM tracks WHERE image = ?1 UNION ALL SELECT 1 FROM artists WHERE image = ?1 LIMIT 1').get(url);

// The same picture in high resolution, for the big covers of Wrapped (the stored ones are 250-320 pixels wide).
const bigArt = (url) =>
  url
    .replace(/ab67616d0000(1e02|4851)/, 'ab67616d0000b273')
    .replace(/ab6761610000(5174|f178)/, 'ab6761610000e5eb')
    .replace(/\/\d+x\d+-/, '/1000x1000-');

module.exports = { knownArt, bigArt, handle, startBackground, backupTo: snapshot, DATA_DIR };
