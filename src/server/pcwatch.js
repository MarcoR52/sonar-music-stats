// Instant capture of what Spotify plays on this PC, read from the Windows media controls (media-watch.ps1).
// Each song is saved when it ends, with the real time listened. Spotify also shows here what plays on the other devices
// of the account: those songs are saved as "elsewhere".
const { spawn } = require('node:child_process');
const path = require('node:path');
const readline = require('node:readline');
const { insertPlay, log } = require('./db');

// Inside the installed app the script lives in app.asar.unpacked (PowerShell cannot read from the asar archive).
const SCRIPT = path.join(__dirname, 'media-watch.ps1').replace('app.asar' + path.sep, 'app.asar.unpacked' + path.sep);

let cur = null; // song being played
let nowPlaying = null; // shown in the interface
let active = false;
let lastLine = 0;
let saved = 0;
let onSaved = () => {}; // set by the API: fetch the artwork of a song as soon as it is saved

const keyOf = (p) => `${p.title}\u0001${p.artist}`;

let opened = false; // whether a first song has been seen since Sonar started

function finish(reason) {
  if (!cur) return;
  const c = cur;
  cur = null;
  if (c.played < 5000) return; // a few seconds do not count
  if (!c.album) return; // Spotify ads have no album: they are not music
  const ok = insertPlay({
    ts: c.start,
    ms: Math.min(c.played, c.dur || c.played),
    track: c.title,
    artist: c.artist,
    album: c.album || null,
    platform: c.away > c.played / 2 ? 'elsewhere' : 'computer',
    skipped: c.dur ? c.lastPos < c.dur - 15000 : null,
    reason_end: reason,
    source: 'pc',
    origin: 'pc',
  });
  if (ok) {
    saved++;
    onSaved();
  }
}

function onState(s) {
  lastLine = s.t;
  const p = s.playing;
  if (!p || !p.title) {
    finish('closed');
    nowPlaying = null;
    return;
  }
  const playing = p.status === 'Playing';
  // Spotify ads have no album: they are never saved, and never shown as "playing" either.
  nowPlaying = p.album ? { title: p.title, artist: p.artist, album: p.album, playing, pos: p.pos, dur: p.dur } : null;
  const key = keyOf(p);
  // the same song starting over = a repeat
  if (cur && cur.key === key && p.pos + 10000 < cur.lastPos && cur.played > 30000) finish('repeat');
  if (cur && cur.key !== key) finish('next');
  if (!cur) {
    if (!playing) return;
    cur = {
      key,
      title: p.title,
      artist: p.artist,
      album: p.album,
      dur: p.dur,
      start: s.t - (p.pos || 0),
      // Sonar was opened mid-song: what had already played counts too.
      played: opened ? 0 : Math.min(p.pos || 0, p.dur || p.pos || 0),
      away: 0, // of the time played, how much sounded on another device
      last: s.t,
      lastPos: p.pos,
    };
    if (p.here === false) cur.away = cur.played;
    opened = true;
    return;
  }
  if (playing) {
    const step = Math.min(5000, Math.max(0, s.t - cur.last));
    cur.played += step;
    if (p.here === false) cur.away += step;
    cur.pausedAt = null;
  } else {
    cur.pausedAt = cur.pausedAt || s.t;
    if (s.t - cur.pausedAt > 30 * 60000) {
      finish('paused');
      return;
    } // a long pause ends the play
  }
  cur.last = s.t;
  cur.lastPos = p.pos;
  cur.dur = p.dur || cur.dur;
}

// By its full path: a program called the same in another folder must never run in its place.
const POWERSHELL = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
let ps = null;
process.on('exit', () => {
  finish('shutdown');
  ps?.kill();
});

function start() {
  if (process.platform !== 'win32') return;
  ps = spawn(POWERSHELL, ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', SCRIPT, '-ParentPid', String(process.pid)], {
    windowsHide: true,
  });
  active = true;
  readline.createInterface({ input: ps.stdout }).on('line', (line) => {
    try {
      onState(JSON.parse(line));
    } catch {
      /* incomplete line */
    }
  });
  ps.stderr.on('data', () => {});
  // It closed, or Windows did not let it start: another try in a while. Only one of the two counts.
  let over = false;
  const again = (code, wait) => {
    if (over) return;
    over = true;
    active = false;
    finish('stopped');
    log('pc', 0, `pc-restart:${code}`);
    setTimeout(start, wait);
  };
  ps.on('exit', (code) => again(code, 10000));
  ps.on('error', (e) => again(e.code || 'error', 5 * 60000));
}

const setOnSaved = (fn) => {
  onSaved = fn;
};

const status = () => ({ pcActive: active && Date.now() - lastLine < 15000, nowPlaying, pcSaved: saved });

module.exports = { start, status, setOnSaved, onState };
