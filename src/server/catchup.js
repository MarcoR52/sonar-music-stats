// After an import there can be thousands of songs and artists that were never looked up. The regular pass does a small
// batch every 10 minutes; this one keeps going until everything new has been looked up once, and says how far it is.
const { db } = require('./db');
const images = require('./images');
const { enrichGenres } = require('./genres');
const { enrichYears } = require('./years');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// What has never been looked up. Looked up and not found counts as done: the regular pass retries it later.
const left = {
  art: () =>
    db
      .prepare(
        `SELECT (SELECT count(DISTINCT p.tkey) FROM plays p LEFT JOIN tracks x ON x.tkey = p.tkey WHERE p.source <> 'sample' AND x.tkey IS NULL)
        + (SELECT count(DISTINCT p.akey) FROM aplays p LEFT JOIN artists x ON x.akey = p.akey WHERE p.source <> 'sample' AND x.akey IS NULL) n`,
      )
      .get().n,
  genres: () =>
    db
      .prepare(
        `SELECT count(DISTINCT a.akey) n FROM artists a JOIN aplays p ON p.akey = a.akey
        WHERE p.source <> 'sample' AND a.genres_manual = 0 AND a.genres_fetched IS NULL`,
      )
      .get().n,
  years: () =>
    db
      .prepare(
        `SELECT count(DISTINCT p.tkey) n FROM plays p JOIN tracks x ON x.tkey = p.tkey
        WHERE p.source <> 'sample' AND x.year IS NULL AND x.year_fetched IS NULL`,
      )
      .get().n,
};
const work = {
  art: () => images.enrich({ tracks: 150, artists: 60 }),
  genres: () => enrichGenres(25),
  years: () => enrichYears(120),
};

let job = null;
let running = false;

async function step(name) {
  let now = left[name]();
  if (!now) return true;
  job = { step: name, done: 0, total: now };
  for (let stuck = 0; now > 0 && stuck < 3;) {
    const r = await work[name]();
    if (r?.busy) {
      await sleep(2000); // the regular pass is on it: wait for it
      continue;
    }
    if (r?.offline) return false; // no connection: the next start or import goes on
    const after = left[name]();
    stuck = after < now ? 0 : stuck + 1;
    now = after;
  }
  return true;
}

// Never two at once; a call while it runs is not needed, since it counts again at every step.
async function run() {
  if (running) return;
  running = true;
  try {
    for (const name of ['art', 'genres', 'years']) if (!(await step(name))) break;
  } catch (e) {
    console.error('Catch-up:', e.message);
  } finally {
    job = null;
    running = false;
  }
}

// Counted when asked, so the bar moves with every song and artist, not only after each batch.
function progress() {
  if (!job) return null;
  const now = left[job.step]();
  job.total = Math.max(job.total, now); // an import during the work adds more
  return { step: job.step, done: job.total - now, total: job.total };
}

module.exports = { run, progress };
