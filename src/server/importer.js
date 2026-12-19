// Imports the JSON files of a Spotify data export (extended streaming history, or the basic one-year history).
const { db, insertPlay, tx, log } = require('./db');

function normalize(e) {
  // Extended history: Streaming_History_Audio_*.json / endsong_*.json
  if ('ms_played' in e) {
    if (!e.master_metadata_track_name) return null; // podcasts and videos are skipped
    const end = Date.parse(e.ts);
    return {
      ts: end - e.ms_played,
      ms: e.ms_played,
      track: e.master_metadata_track_name,
      artist: e.master_metadata_album_artist_name,
      album: e.master_metadata_album_album_name,
      uri: e.spotify_track_uri,
      platform: simplifyPlatform(e.platform),
      country: e.conn_country,
      reason_start: e.reason_start,
      reason_end: e.reason_end,
      shuffle: e.shuffle,
      skipped: e.skipped,
      offline: e.offline,
      source: 'export',
    };
  }
  // Basic history: StreamingHistory_music_*.json
  if ('msPlayed' in e && e.trackName) {
    const end = Date.parse(e.endTime.replace(' ', 'T') + 'Z');
    return { ts: end - e.msPlayed, ms: e.msPlayed, track: e.trackName, artist: e.artistName, source: 'export' };
  }
  return null;
}

function simplifyPlatform(p = '') {
  const s = p.toLowerCase();
  if (s.includes('android') || s.includes('ios') || s.includes('iphone')) return 'mobile';
  if (s.includes('web')) return 'web';
  if (s.includes('windows') || s.includes('os x') || s.includes('macos') || s.includes('linux')) return 'computer';
  if (s.includes('cast') || s.includes('speaker') || s.includes('sonos') || s.includes('echo')) return 'speaker';
  if (s.includes('tv') || s.includes('playstation') || s.includes('xbox')) return 'tv';
  if (s.includes('car') || s.includes('auto')) return 'car';
  return p ? 'other' : null;
}

// A failure the screen can explain in the user's language.
const fail = (code, message) => Object.assign(new Error(message), { code });
const isHistory = (e) => e && typeof e === 'object' && ('ms_played' in e || 'msPlayed' in e);

// The text of a file, read as a streaming history; anything else is refused with the reason.
function parseExport(text) {
  let entries;
  try {
    entries = JSON.parse(text);
  } catch {
    throw fail('notJson', 'This file is not JSON.');
  }
  if (!Array.isArray(entries) || !entries.some(isHistory)) throw fail('notSpotify', 'This file is not a Spotify streaming history.');
  return entries;
}

function importExport(entries, fileName = 'export') {
  if (!Array.isArray(entries) || !entries.some(isHistory)) throw fail('notSpotify', 'This file is not a Spotify streaming history.');
  const rows = entries.map(normalize).filter(Boolean);
  // podcasts, audiobooks and videos have no song
  if (!rows.length) throw fail('noSongs', 'This file has podcasts or videos, but no songs.');
  // Not Math.min(...rows): a big file has more rows than arguments a function can take.
  const min = rows.reduce((m, r) => Math.min(m, r.ts), Infinity),
    max = rows.reduce((m, r) => Math.max(m, r.ts), -Infinity);
  const added = tx(() => {
    // The export wins: it replaces what ListenBrainz recorded for the same dates.
    db.prepare(`DELETE FROM plays WHERE source='listenbrainz' AND ts BETWEEN ? AND ?`).run(min, max);
    let n = 0;
    for (const r of rows) if (insertPlay(r)) n++;
    return n;
  });
  log('export', added, `import:${fileName}`);
  return { added, repeated: rows.length - added, ignored: entries.length - rows.length, from: min, to: max };
}

module.exports = { importExport, parseExport, simplifyPlatform };
