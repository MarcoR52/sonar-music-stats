// Live capture from ListenBrainz (free public API, no key).
// ListenBrainz records what plays on Spotify on any device, even while this PC is off.
const { db, DATA_DIR, snapshot, kvGet, kvSet, insertPlay, completePlay, cleanText, tkeyOf, tx, log } = require('./db');
const { request } = require('./net');
const { indexBySong, buildTimeline, samePlay, clipTo } = require('./timeline');
const path = require('node:path');
const settings = require('./settings');

const API = 'https://api.listenbrainz.org/1';
const user = () => settings.get('listenbrainzUser');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function get(path) {
  for (let i = 0; i < 4; i++) {
    const r = await request(`${API}${path}`, { headers: { 'User-Agent': 'Sonar/1.0 (estadisticas personales)' } });
    if (r.status === 429) {
      await sleep((Number(r.headers.get('X-RateLimit-Reset-In')) || 5) * 1000);
      continue;
    }
    if (!r.ok) throw new Error(`ListenBrainz answered ${r.status}`);
    return r.json();
  }
  throw new Error('ListenBrainz: too many requests');
}

// One ListenBrainz listen in the shape the timeline works with.
function toListen(l) {
  const m = l.track_metadata || {},
    a = m.additional_info || {};
  const id = String(a.spotify_id || '').match(/track\/([A-Za-z0-9]+)/)?.[1];
  const lastfm = /lastfm/i.test(a.submission_client || '');
  const spotify = !lastfm && a.music_service === 'spotify.com' && a.submission_client === 'listenbrainz';
  // Artist list: Spotify's when present; otherwise (plays imported from Last.fm) MusicBrainz's.
  const artists = (a.artist_names?.length ? a.artist_names : (m.mbid_mapping?.artists || []).map((x) => x.artist_credit_name))
    .filter(Boolean)
    .map(cleanText);
  const track = cleanText(m.track_name || '');
  const artist = cleanText(m.artist_name || '');
  return {
    kind: spotify ? 'spotify' : 'lastfm',
    ts: l.listened_at * 1000,
    dur: Number(a.duration_ms) || (Number(a.duration) ? Number(a.duration) * 1000 : 0),
    tkey: tkeyOf(track, artists[0] || artist),
    track,
    artist,
    album: m.release_name ? cleanText(m.release_name) : null,
    artists,
    artistIds: (a.spotify_artist_ids || []).map((u) => String(u).match(/artist\/([A-Za-z0-9]+)/)?.[1] || null),
    uri: id ? `spotify:track:${id}` : null,
    source: 'listenbrainz',
    origin: lastfm ? 'lb-lastfm' : spotify ? 'lb-spotify' : 'lb-other',
  };
}

// Rebuilds the stored ListenBrainz plays from `fromMs` on. Always starting from the raw listens means that late
// arrivals (the other half of a play, a song length) correct what was stored before instead of piling up.
function storeListens(batch, fromMs = 0) {
  const listens = batch.map(toListen).filter((l) => l.track && l.artist);
  const count = () => db.prepare('SELECT count(*) n FROM plays').get().n;
  const saveLength = db.prepare(`INSERT INTO tracks(tkey, duration, fetched) VALUES (?,?,0)
    ON CONFLICT(tkey) DO UPDATE SET duration = excluded.duration`);
  const length = db.prepare('SELECT duration FROM tracks WHERE tkey = ?');
  return tx(() => {
    const before = count();
    for (const l of listens) if (l.kind === 'spotify' && l.dur) saveLength.run(l.tkey, l.dur);
    const { plays, backfillUntil } = buildTimeline(listens, {
      durationOf: (k) => length.get(k)?.duration || 0,
      backfillUntil: Number(kvGet('lb_backfill_until', 0)),
    });
    if (backfillUntil) kvSet('lb_backfill_until', backfillUntil);
    db.prepare("DELETE FROM plays WHERE source = 'listenbrainz' AND ts >= ?").run(fromMs);

    const pcRows = db
      .prepare('SELECT id, ts, ms, tkey, uri, skipped FROM plays WHERE source = ? AND ts >= ? ORDER BY ts')
      .all('pc', fromMs - 3600000);
    const exported = db.prepare("SELECT min(ts) a, max(ts) b FROM plays WHERE source = 'export'").get();
    const longest = () => pcRows.reduce((m, r) => Math.max(m, r.ms), 60000);
    const reach = longest();
    const pcOf = indexBySong(pcRows);
    const matched = new Set();
    const rest = [];
    for (const p of plays) {
      if (p.start < fromMs) continue;
      if (exported.a != null && p.start >= exported.a && p.start <= exported.b) continue; // the export wins
      const pc = pcOf(p.tkey, p.start - reach, p.start + Math.max(p.ms, 60000)).find((r) => !matched.has(r.id) && samePlay(p, r));
      if (!pc) {
        rest.push(p);
        continue;
      }
      matched.add(pc.id);
      if (!pc.uri && p.uri) completePlay(pc.id, p);
      // Sonar was opened mid-song: it only timed the last part, although the song was heard to the end.
      if (p.origin === 'lb-spotify' && !pc.skipped && p.ms > pc.ms + 10000) {
        pc.ms = p.ms;
        db.prepare('UPDATE plays SET ms = ? WHERE id = ?').run(Math.round(p.ms), pc.id);
      }
    }
    const clipReach = longest(); // some have just been extended
    for (const p of rest) {
      const { start, ms } = clipTo(p, pcRows, clipReach);
      if (ms >= 5000) insertPlay({ ...p, ts: start, ms, exact: true });
    }
    return Math.max(0, count() - before);
  });
}

// Walks the history backwards from now. ListenBrainz adds plays late (sometimes hours) with their real play time,
// so every pass re-reads the last 48 h; anything already stored is not duplicated.
const LOOKBACK = 48 * 3600;
const MARGIN = 2 * 3600000; // the oldest listens of a pass only give context to the next ones
const TIMELINE = '2';
async function syncListenBrainz() {
  const u = user();
  if (!u) return { skipped: 'not configured' };
  // Plays stored by older versions were computed differently: read everything once more and rebuild them.
  const rebuild = kvGet('lb_timeline') !== TIMELINE;
  const last = rebuild ? 0 : Number(kvGet('lb_since', 0));
  const since = last ? last - LOOKBACK : 0;
  let maxTs = null,
    newest = last;
  const batch = [];
  for (;;) {
    // The API does not accept min_ts and max_ts together: page down with max_ts and stop at what is already stored.
    const q = new URLSearchParams({ count: '1000' });
    if (maxTs) q.set('max_ts', String(maxTs));
    const j = await get(`/user/${encodeURIComponent(u)}/listens?${q}`);
    const listens = j.payload?.listens || [];
    if (!listens.length) break;
    for (const l of listens)
      if (l.listened_at > since) {
        batch.push(l);
        newest = Math.max(newest, l.listened_at);
      }
    const oldest = listens[listens.length - 1].listened_at;
    if (oldest <= since || listens.length < 1000) break;
    if (maxTs && oldest >= maxTs) break; // it does not move: the end, or a fault of the service
    maxTs = oldest;
  }
  batch.reverse(); // oldest first
  if (rebuild && batch.length && db.prepare("SELECT 1 FROM plays WHERE source = 'listenbrainz' LIMIT 1").get())
    snapshot(path.join(DATA_DIR, `sonar-before-rebuild-${Date.now()}.db`));
  const added = batch.length ? storeListens(batch, since ? since * 1000 + MARGIN : 0) : 0;
  if (batch.length) kvSet('lb_timeline', TIMELINE);
  kvSet('lb_since', newest);
  kvSet('lb_last_sync', Date.now());
  kvSet('lb_last_added', added);
  // Every check is logged. Consecutive checks with nothing new are grouped into one row (time of the last one and how
  // many in a row), so the log does not fill up with identical rows.
  const top = db.prepare('SELECT id, source, added, message FROM sync_log ORDER BY id DESC LIMIT 1').get();
  if (added) log('listenbrainz', added, `read:${batch.length}`);
  else if (top?.source === 'listenbrainz' && top.added === 0 && /^idle:/.test(top.message)) {
    const n = (Number(top.message.split(':')[1]) || 1) + 1;
    db.prepare('UPDATE sync_log SET at = ?, message = ? WHERE id = ?').run(Date.now(), `idle:${n}`, top.id);
  } else log('listenbrainz', 0, 'idle:1');
  return { added, read: batch.length };
}

// ---------- Last.fm import nudge ----------
// ListenBrainz imports Last.fm through a queue of all its users that can take hours to come round. Reconnecting
// Last.fm on its website moves your account to the front. With the user's permission, Sonar does the same every 15 min
// using their listenbrainz.org session (that endpoint only accepts the website session, not the API token).
const NUDGE_EVERY = 15 * 60000;
async function nudgeLastfm({ force = false } = {}) {
  const cookie = settings.get('listenbrainzCookie'),
    lfm = settings.get('lastfmUser');
  if (!cookie || !lfm || !user()) return { skipped: 'not configured' };
  if (!force && Date.now() - Number(kvGet('lb_nudge_at', 0)) < NUDGE_EVERY) return { skipped: 'not due' };
  kvSet('lb_nudge_at', Date.now());
  // Continue from the last imported play instead of importing everything again.
  const li = await get(`/latest-import?user_name=${encodeURIComponent(user())}&service=lastfm`).catch(() => null);
  const from = Number(li?.latest_import) || 0;
  const r = await request('https://listenbrainz.org/settings/music-services/lastfm/connect/', {
    method: 'POST',
    redirect: 'manual', // the session is for this address only
    headers: {
      'Content-Type': 'application/json',
      Cookie: cookie,
      'User-Agent': 'Sonar/1.0 (estadisticas personales)',
      Origin: 'https://listenbrainz.org',
      Referer: 'https://listenbrainz.org/settings/music-services/details/',
    },
    body: JSON.stringify({ external_user_id: lfm, latest_listened_at: from ? new Date(from * 1000).toISOString() : null }),
  });
  const body = await r.json().catch(() => ({}));
  if (r.status === 401 || r.status === 403 || (r.status >= 300 && r.status < 400)) {
    kvSet('lb_nudge_error', 'session-expired');
    return { error: 'session-expired' };
  }
  if (!r.ok) {
    kvSet('lb_nudge_error', `http:${r.status}`);
    return { error: r.status };
  }
  kvSet('lb_nudge_error', '');
  kvSet('lb_nudge_ok', Date.now());
  return { ok: true, pending: body.totalLfmListens };
}

let running = false;
// Re-reads the whole history (for example after importing Last.fm into ListenBrainz). Repeats are not duplicated.
async function resync() {
  kvSet('lb_since', 0);
  return sync();
}

async function sync() {
  if (running) return { busy: true };
  running = true;
  try {
    return await syncListenBrainz();
  } catch (e) {
    log('listenbrainz', 0, e.message);
    return { error: e.message };
  } finally {
    running = false;
  }
}

const status = () => ({
  listenbrainzUser: user() || null,
  nudgeConfigured: !!(settings.get('listenbrainzCookie') && settings.get('lastfmUser')),
  nudgeOk: Number(kvGet('lb_nudge_ok', 0)) || null,
  nudgeError: kvGet('lb_nudge_error', '') || null,
  lastSync: Number(kvGet('lb_last_sync', 0)) || null,
  lastAdded: Number(kvGet('lb_last_added', 0)),
  lastListen: db.prepare(`SELECT ts, track, artist FROM plays WHERE source = 'listenbrainz' ORDER BY ts DESC LIMIT 1`).get() || null,
});

module.exports = { sync, resync, status, nudgeLastfm, storeListens };
