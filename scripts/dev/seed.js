// Development only: fills the database with an invented sample history (source = 'sample').
// Used for the README screenshots. Remove it with: node scripts/dev/seed.js --clear
const { db, tx, akeyOf, tkeyOf } = require('../../src/server/db');

if (process.argv.includes('--clear')) {
  console.log('Removed', db.prepare("DELETE FROM plays WHERE source='sample'").run().changes, 'sample plays');
  process.exit(0);
}

let s = 42;
const rnd = () => (s = (s * 1664525 + 1013904223) % 4294967296) / 4294967296;
const pick = (a) => a[Math.floor(rnd() * a.length)];
const weighted = (items) => {
  const t = items.reduce((x, i) => x + i.w, 0);
  let r = rnd() * t;
  for (const i of items) if ((r -= i.w) < 0) return i;
  return items[0];
};

const ARTISTS = [
  ['Lumen Vale', ['indie pop', 'dream pop']],
  ['Costa Norte', ['spanish indie', 'pop rock']],
  ['Marea Baja', ['spanish indie']],
  ['Orchid Static', ['shoegaze', 'dream pop']],
  ['Kilómetro Cero', ['spanish rap', 'trap']],
  ['Nova Ferrer', ['pop', 'electropop']],
  ['The Paper Tides', ['indie rock']],
  ['Silvana Ruiz', ['flamenco pop', 'pop']],
  ['Hollow Pines', ['folk', 'indie folk']],
  ['DJ Albufera', ['house', 'electronic']],
  ['Velvet Arcade', ['synthwave', 'electronic']],
  ['Ciudad Lenta', ['spanish indie', 'post-punk']],
  ['Ruby Okafor', ['r&b', 'soul']],
  ['Los Faros', ['spanish rock']],
  ['Mint Telescope', ['lo-fi', 'chillhop']],
  ['Amaro', ['spanish rap']],
  ['Glass Harbor', ['ambient', 'electronic']],
  ['Inés Calder', ['singer-songwriter', 'folk']],
  ['North Atlas', ['metalcore', 'rock']],
  ['Selva Polar', ['indie pop', 'electropop']],
  ['Tide & Ember', ['indie folk']],
  ['Bruma', ['techno', 'electronic']],
  ['Kai Moreno', ['reggaeton', 'latin pop']],
  ['Satélite 9', ['pop rock']],
];
const WORDS = [
  'Luz',
  'Norte',
  'Ruido',
  'Verano',
  'Océano',
  'Cristal',
  'Fuego',
  'Ciudad',
  'Lento',
  'Eléctrico',
  'Medianoche',
  'Azul',
  'Distancia',
  'Cometa',
  'Sal',
  'Nubes',
  'Sur',
  'Eco',
  'Papel',
  'Volver',
  'Golden',
  'Static',
  'Echoes',
  'Paper',
  'Highway',
  'Signal',
  'Undertow',
  'Satellite',
  'Neon',
  'Ghost',
  'Bloom',
  'Hours',
];
const title = () => (rnd() < 0.5 ? `${pick(WORDS)} ${pick(WORDS).toLowerCase()}` : pick(WORDS));
const PLATFORMS = [
  { v: 'android OS 14 (Pixel 8)', w: 5 },
  { v: 'windows 10 (10.0.19045; x64)', w: 3 },
  { v: 'web_player windows 10', w: 0.6 },
  { v: 'cast_tv; Chromecast', w: 0.5 },
  { v: 'android_auto', w: 0.4 },
];

const catalog = ARTISTS.map(([name, genres], i) => {
  const albums = Array.from({ length: 2 + Math.floor(rnd() * 3) }, () => title());
  const tracks = Array.from({ length: 8 + Math.floor(rnd() * 18) }, () => ({
    name: title(),
    album: pick(albums),
    dur: 140000 + Math.floor(rnd() * 160000),
    w: rnd() ** 2.5,
  }));
  return { name, genres, tracks, base: 1 / (i + 1.5), start: rnd() < 0.3 ? rnd() : 0 }; // some artists are discovered later
});

const { simplifyPlatform } = require('../../src/server/importer');
const ins =
  db.prepare(`INSERT INTO plays (ts,ms,track,artist,akey,tkey,album,uri,platform,reason_start,reason_end,shuffle,skipped,offline,source)
  VALUES (?,?,?,?,?,?,?,NULL,?,?,?,?,?,?, 'sample')`);
const end = Date.now(),
  start = end - 900 * 86400000;
let n = 0;
tx(() => {
  db.prepare("DELETE FROM plays WHERE source='sample'").run();
  for (const a of catalog)
    db.prepare('INSERT OR REPLACE INTO artists(akey,name,genres,fetched) VALUES(?,?,?,?)').run(
      akeyOf(a.name),
      a.name,
      JSON.stringify(a.genres),
      Date.now(),
    );
  for (let day = start; day < end; day += 86400000) {
    const t = (day - start) / (end - start);
    if (rnd() < 0.06) continue; // days without music
    const weekend = [0, 6].includes(new Date(day).getDay());
    const sessions = 1 + Math.floor(rnd() * (weekend ? 4 : 3));
    for (let k = 0; k < sessions; k++) {
      const hour = weighted([
        { h: 8, w: 2 },
        { h: 9, w: 1 },
        { h: 13, w: 1.5 },
        { h: 17, w: 2 },
        { h: 19, w: 2.5 },
        { h: 21, w: 3 },
        { h: 23, w: 1.5 },
        { h: 1, w: 0.4 },
      ]).h;
      let ts = new Date(day).setHours(hour, Math.floor(rnd() * 60), 0, 0);
      const platform = weighted(PLATFORMS.map((p) => ({ ...p }))).v;
      const shuffle = rnd() < 0.6;
      const len = 4 + Math.floor(rnd() * 22);
      const pool = catalog.filter((a) => a.start <= t);
      for (let i = 0; i < len; i++) {
        // tastes change over time
        const a = weighted(pool.map((x, j) => ({ ...x, w: x.base * (1 + Math.sin(t * 6 + j) * 0.8) + 0.02 })));
        const tr = weighted(a.tracks.map((x) => ({ ...x, w: x.w + 0.02 })));
        const skipped = rnd() < (shuffle ? 0.22 : 0.1);
        const ms = skipped ? 3000 + Math.floor(rnd() * 25000) : tr.dur - Math.floor(rnd() * 4000);
        ins.run(
          ts,
          ms,
          tr.name,
          a.name,
          akeyOf(a.name),
          tkeyOf(tr.name, a.name),
          tr.album,
          simplifyPlatform(platform),
          'clickrow',
          skipped ? 'fwdbtn' : 'trackdone',
          +shuffle,
          +skipped,
          +(rnd() < 0.05),
        );
        ts += ms + 500;
        n++;
      }
    }
  }
});
db.exec(`INSERT INTO credits(play_id, akey, name, pos) SELECT id, akey, artist, 0 FROM plays p
  WHERE NOT EXISTS (SELECT 1 FROM credits c WHERE c.play_id = p.id)`);
console.log(`Sample history created: ${n} plays.`);
