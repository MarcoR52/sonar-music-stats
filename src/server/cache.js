// Statistics are computed once and kept until the data they come from changes, so going back to a section is instant.
// - A new or removed play (or its artists) invalidates everything at once.
// - Covers, photos and genres found in the background only refresh what is kept every 30 seconds at most: during a
//   long search for artwork the pages stay fast and still fill in.
// - Whatever the user changes (genres, settings, an import) clears it straight away.
// The sections opened lately are computed again in the background when the data changes, before they are asked for.
const { db, kvGet, kvSet } = require('./db');

// The change counters it reads are kept by db.js (table revs).
const readRevs = db.prepare(
  `SELECT max(CASE WHEN name = 'plays' THEN n END) plays, max(CASE WHEN name = 'meta' THEN n END) meta FROM revs`,
);
const META_EVERY = 30000;
const MAX_AGE = 10 * 60000; // "until now" periods also move with the clock
const SIZE = 80;
const store = new Map();
// key → the request, newest last, for the background refresh. Remembered between sessions, so the sections usually
// opened are ready soon after starting the app.
const recent = new Map();
try {
  for (const [route, params] of JSON.parse(kvGet('cache_recent') || '[]')) recent.set(keyOf(route, params), { route, params });
} catch {}
let saveTimer = null;
const saveRecent = () => {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => kvSet('cache_recent', JSON.stringify([...recent.values()].map((r) => [r.route, r.params]))), 5000);
  saveTimer.unref?.();
};

// A period that ends now is the same request a minute later: the end is left out of the key.
function nowParams(params) {
  const p = new URLSearchParams(params);
  if (p.has('to') && p.get('to') !== 'now' && Number(p.get('to')) > Date.now() - 60000) p.set('to', 'now');
  return p;
}
function keyOf(route, params) {
  const p = nowParams(params);
  p.sort();
  return `${route}?${p}`;
}

function fresh(hit, now, revs) {
  if (!hit || hit.plays !== revs.plays || now - hit.at > MAX_AGE) return false;
  return hit.meta === revs.meta || now - hit.at < META_EVERY;
}

function get(route, params, compute) {
  const key = keyOf(route, params);
  const now = Date.now();
  const revs = readRevs.get();
  recent.delete(key);
  recent.set(key, { route, params: String(nowParams(params)) });
  if (recent.size > 12) recent.delete(recent.keys().next().value);
  saveRecent();
  const hit = store.get(key);
  if (fresh(hit, now, revs)) return hit.body;
  const body = compute();
  put(key, body, now, revs);
  return body;
}

function put(key, body, at, revs) {
  store.delete(key);
  store.set(key, { body, at, plays: revs.plays, meta: revs.meta });
  if (store.size > SIZE) store.delete(store.keys().next().value);
}

const clear = () => store.clear();

// Every few seconds, if nothing has been asked for a moment, one stale section of the recent ones is computed again.
let lastAsk = 0;
const touch = () => (lastAsk = Date.now());
function warm(computeFor) {
  const timer = setInterval(() => {
    const now = Date.now();
    if (now - lastAsk < 1500) return;
    const revs = readRevs.get();
    for (const [key, req] of [...recent].reverse()) {
      if (fresh(store.get(key), now, revs)) continue;
      try {
        const params = new URLSearchParams(req.params);
        if (params.get('to') === 'now') params.set('to', String(now + 1));
        put(key, computeFor(req.route, params), now, revs);
      } catch {
        recent.delete(key);
      }
      return; // one at a time: the app stays responsive
    }
  }, 2500);
  timer.unref?.();
  return timer;
}

module.exports = { get, clear, touch, warm, keyOf };
