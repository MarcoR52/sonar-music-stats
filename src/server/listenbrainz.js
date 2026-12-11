// Live capture from ListenBrainz (free public API, no key).
// ListenBrainz records what plays on Spotify on any device, even while this PC is off.
const { db, kvGet, kvSet, insertPlay, tx, log, trimOverlaps } = require('./db');
const settings = require('./settings');

const API = 'https://api.listenbrainz.org/1';
const user = () => settings.get('listenbrainzUser');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function get(path) {
  for (let i = 0; i < 4; i++) {
    const r = await fetch(`${API}${path}`, { headers: { 'User-Agent': 'Sonar/1.0 (estadisticas personales)' } });
    if (r.status === 429) {
      await sleep((Number(r.headers.get('X-RateLimit-Reset-In')) || 5) * 1000);
      continue;
    }
    if (!r.ok) throw new Error(`ListenBrainz answered ${r.status}`);
    return r.json();
  }
  throw new Error('ListenBrainz: too many requests');
}

function toPlay(l) {
  const m = l.track_metadata || {},
    a = m.additional_info || {};
  const dur = Number(a.duration_ms) || (Number(a.duration) ? Number(a.duration) * 1000 : 0);
  const id = String(a.spotify_id || '').match(/track\/([A-Za-z0-9]+)/)?.[1];
  return {
    // Plays ListenBrainz reads from Spotify carry the time the song ENDED; those imported from Last.fm, the time it
    // STARTED. Everything is stored as a start time (like the export) so the same play lines up across sources.
    ts: l.listened_at * 1000 - (a.music_service === 'spotify.com' && a.submission_client === 'listenbrainz' && dur ? dur : 0),
    ms: dur || 200000,
    est: !dur,
    track: m.track_name,
    artist: m.artist_name,
    album: m.release_name || null,
    // Artist list: Spotify's when present; otherwise (plays imported from Last.fm) MusicBrainz's.
    artists: a.artist_names?.length ? a.artist_names : (m.mbid_mapping?.artists || []).map((x) => x.artist_credit_name).filter(Boolean),
    artistIds: (a.spotify_artist_ids || []).map((u) => String(u).match(/artist\/([A-Za-z0-9]+)/)?.[1] || null),
    uri: id ? `spotify:track:${id}` : null,
    source: 'listenbrainz',
    origin: /lastfm/i.test(a.submission_client || '') ? 'lb-lastfm' : a.music_service === 'spotify.com' ? 'lb-spotify' : 'lb-other',
  };
}

// Walks the history backwards from now. ListenBrainz adds plays late (sometimes hours) with their real play time,
// so every pass re-reads the last 48 h; anything already stored is not duplicated.
const LOOKBACK = 48 * 3600;
async function syncListenBrainz() {
  const u = user();
  if (!u) return { skipped: 'not configured' };
  const last = Number(kvGet('lb_since', 0));
  const since = last ? last - LOOKBACK : 0;
  let maxTs = null,
    newest = last;
  const batch = [];
  for (let page = 0; page < 500; page++) {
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
    maxTs = oldest;
  }
  batch.reverse(); // oldest first
  const added = tx(() => {
    let n = 0;
    for (const l of batch) if (insertPlay(toPlay(l))) n++;
    if (batch.length) trimOverlaps(batch[0].listened_at * 1000 - 3600000);
    return n;
  });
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
  const r = await fetch('https://listenbrainz.org/settings/music-services/lastfm/connect/', {
    method: 'POST',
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
  if (r.status === 401 || r.status === 403) {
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

module.exports = { sync, resync, status, nudgeLastfm };
