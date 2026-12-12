// Turns raw ListenBrainz listens into one clean timeline: when each song started and how long it really played.
//
// The same play can arrive twice with different meanings:
//   - Spotify listens carry the time the song ENDED (at any point, also when it was skipped or paused).
//   - Last.fm scrobbles carry the time it STARTED... except the ones Last.fm backfilled from Spotify when the account
//     was linked, which carry the END time. Those form the oldest part of the Last.fm history.
// Knowing both ends, the time listened is min(song length, end - start), and nothing overlaps.

const SEC = 1000;
const SAME = 2 * SEC; // two reports of the same instant
const JITTER = 30 * SEC; // Last.fm start times run some seconds ahead of the previous song's end
const DEFAULT_MS = 200 * SEC; // length assumed until the real one is known

// Last.fm scrobbles up to this time are end times. They are recognised because they match Spotify's end time for the
// same song, before the first scrobble that clearly marks a start (its Spotify end comes later).
function findBackfill(spotify, lastfm) {
  let until = 0;
  const songs = new Set();
  for (const l of lastfm) {
    const ends = spotify.filter((s) => s.tkey === l.tkey);
    if (ends.some((s) => s.ts > l.ts + 20 * SEC && s.ts <= l.ts + s.dur + 60 * SEC)) break;
    if (ends.some((s) => Math.abs(s.ts - l.ts) <= SAME)) {
      until = l.ts;
      songs.add(l.tkey);
    }
  }
  return songs.size >= 2 ? until : 0; // one match alone can be a song played twice in a row
}

// listens: [{ kind: 'spotify' | 'lastfm', ts, dur, tkey, ... }] with ts in ms and dur in ms (0 when unknown).
// Returns { plays, backfillUntil }: the same objects (Spotify's when both exist) with `start`, `ms` and `est`.
function buildTimeline(listens, { durationOf = () => 0, backfillUntil = 0 } = {}) {
  const sorted = [...listens].sort((a, b) => a.ts - b.ts);
  const unique = [];
  for (const l of sorted) if (!unique.some((u) => u.kind === l.kind && u.tkey === l.tkey && Math.abs(u.ts - l.ts) <= SAME)) unique.push(l);
  const spotify = unique.filter((l) => l.kind === 'spotify' && l.dur);
  const lastfm = unique.filter((l) => !(l.kind === 'spotify' && l.dur));

  const until = Math.max(backfillUntil, findBackfill(spotify, lastfm));
  const isBackfill = (l) => l.ts <= until;
  const lengths = new Map(spotify.map((s) => [s.tkey, s.dur]));
  const lengthOf = (l) => l.dur || lengths.get(l.tkey) || durationOf(l.tkey) || 0;

  const ends = [
    ...spotify,
    ...lastfm.filter((l) => isBackfill(l) && !spotify.some((s) => s.tkey === l.tkey && Math.abs(s.ts - l.ts) <= SAME)),
  ].sort((a, b) => a.ts - b.ts);
  const starts = lastfm.filter((l) => !isBackfill(l));

  const plays = [];
  const used = new Set();
  ends.forEach((e, i) => {
    const prevEnd = ends[i - 1]?.ts ?? -Infinity;
    const known = lengthOf(e);
    const dur = known || DEFAULT_MS;
    const earliest = Math.max(prevEnd - JITTER, e.ts - dur - 30 * 60 * SEC);
    const match = starts.filter((l) => !used.has(l) && l.tkey === e.tkey && l.ts >= earliest && l.ts < e.ts).pop();
    if (match) used.add(match);
    const start = match ? (prevEnd - match.ts <= JITTER ? Math.max(match.ts, prevEnd) : match.ts) : Math.max(e.ts - dur, prevEnd);
    plays.push({ ...e, start, ms: Math.max(SEC, Math.min(dur, e.ts - start)), est: !known });
  });
  // Scrobbles whose end is not known (yet): the whole song, unless the next one started earlier.
  for (const l of starts) {
    if (used.has(l)) continue;
    const known = lengthOf(l);
    // Its end did arrive, but with another report in between: that play is already counted from the end.
    if (spotify.some((e) => e.tkey === l.tkey && e.ts > l.ts && e.ts <= l.ts + e.dur + 60 * SEC)) continue;
    plays.push({ ...l, start: l.ts, ms: known || DEFAULT_MS, est: !known, openEnd: true });
  }
  plays.sort((a, b) => a.start - b.start);
  plays.forEach((p, i) => {
    const next = plays[i + 1];
    if (p.openEnd && next && next.start > p.start) p.ms = Math.min(p.ms, next.start - p.start);
  });
  return { plays, backfillUntil: until };
}

// Is this the play that this PC also recorded? Same song, and the two overlap or start together.
function samePlay(p, pc) {
  if (p.tkey !== pc.tkey) return false;
  const overlap = Math.min(p.start + p.ms, pc.ts + pc.ms) - Math.max(p.start, pc.ts);
  return Math.abs(p.start - pc.ts) <= 60 * SEC || overlap >= 0.5 * Math.min(p.ms, pc.ms);
}

// Only one device plays at a time on an account: a play is cut where this PC was already playing something else.
function clipTo(p, pcRows) {
  let start = p.start;
  let end = p.start + p.ms;
  for (const pc of pcRows) {
    const a = pc.ts;
    const b = pc.ts + pc.ms;
    if (b <= start || a >= end) continue;
    if (a > start) end = a;
    else start = b;
  }
  return { start, ms: Math.max(0, end - start) };
}

module.exports = { buildTimeline, samePlay, clipTo };
