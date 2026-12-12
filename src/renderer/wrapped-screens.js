// The screens of Wrapped. Each one is { id, chapter, secs, draw(g, f) }; `f` is the frame: size, safe box, time, colours
// and text sizes. `hold` waits for a button and `ask` for an answer.

const noVersion = (title) => songName(title).replace(/\s*[([].*$/, '') || title; // "Pinky (feat. X)" → "Pinky"
const WR_PACE = 0.75; // everything moves at this speed, so there is time to look
// Where the covers of the first screen float: across, down and size.
const WR_FLOAT = {
  wide: [
    [0.13, 0.3, 1.25],
    [0.87, 0.34, 1.35],
    [0.09, 0.68, 0.9],
    [0.92, 0.72, 0.85],
    [0.33, 0.88, 0.7],
    [0.68, 0.87, 0.8],
    [0.2, 0.83, 1],
    [0.81, 0.88, 0.75],
  ],
  tall: [
    [0.2, 0.2, 1.2],
    [0.78, 0.17, 1.3],
    [0.5, 0.27, 0.9],
    [0.2, 0.67, 1.3],
    [0.8, 0.66, 1.1],
    [0.5, 0.74, 1.15],
    [0.88, 0.31, 0.7],
    [0.82, 0.81, 0.9],
  ],
};
// The light of each screen and the part it leaves dark for the texts. In the vertical image both can change.
const echo = (seed = 0) => ({
  kind: 'pulse',
  from: [0.5, -0.12],
  to: [0.5, 1.12],
  seed,
  quiet: [0.15, 0.2, 0.85, 0.5],
  tall: { quiet: [0, 0.35, 1, 0.58] },
});
const corner = (seed) => ({
  kind: 'ribbon',
  from: [0.4, -0.06],
  to: [1, 0.06],
  reach: 1.2,
  seed,
  quiet: [0, 0.17, 1, 1],
  tall: { from: [0, -0.01], to: [1, 0.03], reach: 0.8, quiet: [0, 0.12, 1, 1] },
});
const beside = { quiet: [0, 0, 0.54, 1] };
const above = { quiet: [0, 0.385, 1, 0.92] };
const WR_LIGHT = {
  cover: { ...echo(), quiet: [0.24, 0.28, 0.76, 0.6], tall: { quiet: [0, 0.38, 1, 0.6] } },
  minutes: {
    kind: 'ribbon',
    from: [0.2, 1.02],
    to: [1, 0.76],
    reach: 1.2,
    quiet: [0, 0, 1, 0.6],
    tall: { from: [0, 0.88], to: [1, 0.74], quiet: [0, 0, 1, 0.55] },
  },
  days: {
    kind: 'ribbon',
    from: [0.8, 1],
    to: [1, 0.1],
    reach: 1.1,
    seed: 3,
    quiet: [0, 0, 0.8, 1],
    tall: { from: [0, 1], to: [1, 0.92], quiet: [0, 0, 1, 0.82] },
  },
  genres: {
    kind: 'ribbon',
    from: [-0.1, 1.05],
    to: [0.6, 0.95],
    reach: 0.9,
    seed: 5,
    quiet: [0, 0, 0.5, 0.78],
    tall: { from: [0, -0.02], to: [1, 0.02], quiet: [0, 0.12, 1, 1] },
  },
  topGenres: corner(7),
  ageAsk: echo(),
  age: { ...echo(), quiet: [0, 0.14, 1, 0.88], tall: { quiet: [0, 0.18, 1, 0.84] } },
  tracks: corner(9),
  guessTrack: echo(2),
  track: {
    kind: 'ribbon',
    from: [0.62, 1],
    to: [0.95, 0],
    reach: 1.5,
    seed: 11,
    ...beside,
    tall: { from: [0, 0.3], to: [1, 0.06], reach: 1.2, ...above },
  },
  topTracks: corner(13),
  albums: {
    kind: 'horizon',
    from: [0.18, 0.93],
    reach: 0.7,
    quiet: [0, 0, 0.5, 0.78],
    tall: { from: [0.5, 0.06], reach: 0.6, quiet: [0, 0.12, 1, 1] },
  },
  album: {
    kind: 'ribbon',
    from: [0.6, 0],
    to: [1, 1],
    reach: 1.5,
    seed: 21,
    ...beside,
    tall: { from: [0, 0.06], to: [1, 0.3], reach: 1.2, ...above },
  },
  artists: {
    kind: 'rays',
    from: [0.5, 0.78],
    quiet: [0, 0.08, 1, 0.46],
    tall: { from: [0.5, 0.76], quiet: [0, 0.1, 1, 0.5] },
  },
  guessArtist: echo(4),
  artist: {
    kind: 'pulse',
    from: [0.79, 0.52],
    to: [0.79, 1.5],
    reach: 1.35,
    ...beside,
    tall: { from: [0.5, -0.1], to: [0.5, 1.12], reach: 1.2, ...above },
  },
  topArtists: {
    kind: 'rays',
    from: [0.9, -0.12],
    seed: 3,
    quiet: [0, 0.14, 1, 1],
    tall: { from: [0.6, -0.06], quiet: [0, 0.13, 1, 1] },
  },
  hour: {
    kind: 'ribbon',
    from: [0, 1.02],
    to: [1, 1],
    reach: 0.7,
    seed: 25,
    quiet: [0, 0, 1, 0.9],
    tall: { from: [0, 0.97], to: [1, 0.94], quiet: [0, 0, 1, 0.84] },
  },
  day: {
    kind: 'ribbon',
    from: [0, 1.04],
    to: [1, 0.96],
    reach: 1,
    seed: 15,
    quiet: [0.5, 0, 1, 0.94],
    tall: { from: [0, 0.94], to: [1, 0.88], quiet: [0, 0, 1, 0.76] },
  },
  summary: {
    kind: 'pulse',
    from: [0.185, 0.45],
    to: [0.6, 1.3],
    reach: 1.3,
    quiet: [0.35, 0, 1, 0.86],
    tall: { from: [0.5, -0.1], to: [0.5, 1.12], reach: 1.2, ...above },
  },
};

function wrFrame(g, W, H, time, chapter, light) {
  const tall = H > W;
  const small = tall ? 40 : clamp(H * 0.031, 17, 34);
  // In the vertical image the top and the bottom are left free for the buttons of TikTok and Instagram; in the app, the
  // top belongs to the progress bar and the buttons.
  const box = tall ? { x: 84, y: 230, w: W - 168, h: 1350 } : { x: W * 0.05, y: Math.max(84, H * 0.125), w: W * 0.9 };
  box.h ??= H * 0.93 - box.y;
  const [ground, text, ramp] = WR_COLORS[chapter];
  const own = { ...light, ...(tall ? light?.tall : null) };
  glow(g, { ramp, ...own }, 0, 0, W, H, time * WR_PACE + 3);
  return { W, H, tall, time: time * WR_PACE, box, small, mid: small * (tall ? 1.35 : 1.5), ground, text, ramp, soft: WR_SOFT };
}

function wrCover(g, f, title, label, d) {
  const { W, H, tall, small, time } = f;
  // covers floating at both sides, on the way of the waves
  const items = d.albums.slice(0, 8);
  items.forEach((it, i) => {
    const [px, py, k] = (tall ? WR_FLOAT.tall : WR_FLOAT.wide)[i];
    const size = (tall ? W * 0.2 : H * 0.17) * k * ease(time, 0.3 + i * 0.1, 0.9);
    if (size < 1) return;
    const x = W * px + Math.sin(time * 0.5 + i * 2) * small * 0.4;
    const y = H * py + Math.cos(time * 0.42 + i * 1.7) * small * 0.6;
    art(g, it.image, it.name, x - size / 2, y - size / 2, size);
  });
  const w = W * (tall ? 0.84 : 0.5);
  const h = H * (tall ? 0.17 : 0.34);
  const y = H * (tall ? 0.38 : 0.26);
  const th = bigText(g, title, (W - w) / 2, y, w, h, f.text, { max: 2, show: ease(time, 0.1, 0.9), align: 'center' });
  plain(g, label, (W - w) / 2, y + th + small * 1.1, w, small, f.soft, { show: ease(time, 0.6), align: 'center' });
}

// A number and what it counts, next to (or over) a piece made of the user's music. `wall(x, y, w, h)` draws the piece:
// on the right half with `side`, along the bottom without it.
function wrCount(g, f, { value, label, above, note, facts, side, wall }) {
  const { box, W, H, tall, small, time } = f;
  side &&= !tall;
  const out = 1 - ease(time, 0.1, 1);
  const edge = side ? W : H * (wall ? (tall ? 0.52 : 0.56) : tall ? 0.6 : 0.78);
  if (wall) {
    if (side) wall(W * 0.5 + out * W * 0.5, 0, W * 0.5, H);
    else wall(0, edge + out * (H - edge), W, H - edge);
  }
  const w = side ? W * 0.45 - box.x : tall || !facts ? box.w : box.w * 0.56;
  let y = box.y;
  y += plain(g, above, box.x, y, w, f.mid, f.soft, { show: ease(time, 0.1) }) + small * 0.7;
  const full = inkSize(num(value));
  const room = side ? H * 0.46 : edge - y - small * (note ? 5.2 : 3.6) - (tall && facts ? small * 5 : 0);
  // The scale comes from the final number, so it does not jump while it counts.
  const sy = Math.min(room / full.height, (w / full.width) * 1.1);
  const sx = Math.min(w / full.width, sy * 1.15);
  const height = full.height * sy;
  const shown = num(Math.round(value * ease(time, 0.15, 1.6)));
  bigLine(g, shown, box.x, y, inkSize(shown).width * sx, height, f.text, { show: ease(time, 0.1), wide: 9, tall: 9 });
  y += height + small * 1.1;
  y += plain(g, label, box.x, y, w, f.mid * 1.2, f.text, { weight: 800, show: ease(time, 0.5) });
  if (note) y += plain(g, note, box.x, y + small * 0.2, w, small, f.soft, { show: ease(time, 0.8), max: 2 });
  if (!facts) return;
  if (tall) figures(g, f, facts.slice(0, 3), box.x, y + small * 1.2, box.w);
  else figures(g, f, facts, box.x + box.w * 0.6, box.y + f.mid * 2, box.w * 0.4, { per: 2 });
}

// The same figure repeated, each line breathing at its own pace.
function wrRepeat(g, f, above, text) {
  const { box, W, H, tall, small, time } = f;
  const top = box.y + plain(g, above, box.x, box.y, box.w, f.mid, f.soft, { show: ease(time, 0.1) }) + small;
  const end = H * (tall ? 0.82 : 0.95);
  const n = tall ? 5 : 3;
  const m = inkSize(text);
  const each = (end - top) / (n + (n - 1) * 0.16);
  const width = Math.min(tall ? box.w : W * 0.78, ((each * m.width) / m.height) * 1.15);
  // the light runs from one line to the next, like an echo
  for (let i = 0; i < n; i++) {
    const lit = 0.16 + 0.84 * Math.max(0, Math.cos(time * 1.1 - i * 0.9)) ** 2;
    g.save();
    g.globalAlpha = lit;
    bigLine(g, text, box.x, top + i * each * 1.16, width, each, f.text, { show: ease(time, 0.2 + i * 0.12) });
    g.restore();
  }
}

// The number one: its picture over its pattern on one side; on the other its name, its figures and what goes with it.
function wrHero(g, f, { image, name, round, lead, note, facts, more }) {
  const { box, W, H, tall, small, time } = f;
  const pic = tall ? { x: 0, y: 0, w: W, h: H * 0.36 } : { x: W * 0.58, y: 0, w: W * 0.42, h: H };
  const size = Math.min(pic.w, pic.h) * 0.76;
  const pop = ease(time, 0.25, 0.9);
  if (pop > 0) {
    g.save();
    g.translate(pic.x + pic.w / 2, pic.y + pic.h / 2 + (tall ? H * 0.03 : H * 0.02));
    g.scale(pop, pop);
    art(g, image, name, -size / 2, -size / 2, size, round);
    g.restore();
  }
  const x = box.x;
  const w = tall ? box.w : W * 0.54 - x;
  const bottom = tall ? H * 0.835 : H * 0.94;
  let y = tall ? H * 0.385 : box.y;
  y += plain(g, lead, x, y, w, f.mid, f.soft, { show: ease(time, 0.2) }) + small * 0.7;
  const below = (note ? small * 1.9 : 0) + (facts ? small * 4.4 : 0) + (more ? small * (tall ? 9.2 : 10.2) : 0) + small;
  const room = clamp(bottom - y - below, H * 0.07, H * (tall ? 0.13 : 0.34));
  y +=
    bigText(g, name, x, y, w, room, f.text, { max: name.length > 55 ? 4 : name.length > 28 ? 3 : 2, show: ease(time, 0.35, 1) }) +
    small * 1.1;
  if (note) y += plain(g, note, x, y, w, small, f.soft, { weight: 700, show: ease(time, 0.7), max: 1 }) + small * 0.6;
  if (facts) {
    figures(g, f, facts, x, y + small * 0.2, w);
    y += small * 4.4;
  }
  if (more) strip(g, f, more.title, more.items, x, y + small * 0.3, w, bottom - y - small * 0.3, { round: more.round });
}

// Top five: bands of flat colour, each thinner than the one before.
function wrTop(g, f, { title, items, round, pictures = true }) {
  const { box, W, H, tall, small, time } = f;
  const top = tall ? 360 : Math.max(box.y + small * 3.4, H * 0.23);
  const bottom = tall ? H * 0.83 : H * 0.965;
  const caps = tall ? 72 : (top - box.y) * 0.5;
  inRect(g, 0, box.y - 10, W, top - box.y + 10, () => {
    const show = ease(time, 0.05);
    nameLine(g, title, box.x, (tall ? 230 : box.y) + (1 - show) * caps * 2, box.w, caps, f.text);
  });
  // the first ones are a little taller
  const parts = items.map((_, i) => 1.25 - i * 0.08);
  const sum = parts.reduce((a, b) => a + b, 0);
  const right = box.x + box.w;
  const numberCaps = Math.min(((bottom - top) / items.length) * 0.24, small * 1.5);
  const widest = Math.max(...items.map((it) => inkSize(it.figure[0]).width));
  const sideW = tall ? 0 : Math.max((widest * numberCaps) / inkSize('H').height, small * 9.2);
  let y = top;
  items.forEach((it, i) => {
    const h = ((bottom - top) * parts[i]) / sum;
    const inner = h * 0.84;
    // the fifth comes first and the number one last
    const show = ease(time, 0.15 + (items.length - i) * 0.18, 0.9);
    inRect(g, 0, y, W, h, () => {
      g.translate(0, (1 - show) * h);
      const rank = small * 1.9;
      nameLine(g, String(i + 1), box.x, y + inner * 0.5 - small * 0.42, rank, small * 0.84, f.text);
      let x = box.x + rank;
      if (pictures) art(g, it.image, it.name, x, y, inner, round);
      else genreTile(g, it.key, i, x, y, inner, inner, time);
      x += inner + small;
      const [value, unit] = it.figure;
      const line = Math.min(inner * 0.26, small * 1.05);
      const foot = y + inner * 0.94 - line * 1.2;
      if (!tall) {
        nameLine(g, value, right - sideW, y + inner * 0.13, sideW, numberCaps, f.text);
        plain(g, unit, right - sideW, foot, sideW, line * 0.92, f.soft, { max: 1, fit: true });
      }
      const nameW = right - sideW - (tall ? 0 : small * 1.2) - x;
      nameLine(g, it.name, x, y + inner * 0.11, nameW, inner * 0.38, f.text);
      const note = tall ? [it.brief || value, it.note].filter(Boolean).join(' · ') : it.note;
      plain(g, note, x, foot, nameW, line, f.soft, { max: 1 });
    });
    y += h;
  });
}

function wrQuestion(g, f, title) {
  const { W, H, tall, box, time } = f;
  bigText(g, title, box.x, H * (tall ? 0.36 : 0.17), box.w, H * (tall ? 0.2 : 0.3), f.text, {
    max: 2,
    tall: 1.15,
    align: 'center',
    show: ease(time, 0.1),
  });
}

// One ring per year, like a tree, and the years of the music behind it.
function wrAge(g, f, age, bet, still) {
  const { box, W, H, tall, small, time } = f;
  const n = Math.round(age.age * ease(time, 0.1, 1.8));
  const x = box.x;
  const w = tall ? box.w : box.w * 0.46;
  let y = tall ? H * 0.2 : box.y;
  y += plain(g, t('wr.ageIs'), x, y, w, f.mid, f.soft, { show: ease(time, 0.1) }) + small * 0.7;
  y += bigLine(g, String(n), x, y, w, H * (tall ? 0.2 : 0.42), f.text).h + small * 1.2;
  const now = new Date().getFullYear();
  y += plain(g, t('wr.ageWhy', { a: age.from, b: Math.min(age.to, now) }), x, y, w, small, f.soft, { show: ease(time, 0.9) });
  if (bet && !still) {
    const verdict = bet === age.age ? t('wr.ageHit') : t('wr.ageMiss', { n: bet, x: Math.abs(bet - age.age) });
    y += plain(g, verdict, x, y + small * 0.3, w, small, f.text, { weight: 800, show: ease(time, 1.5) }) + small * 0.3;
  }
  // bars: how much you play from each year
  const years = new Map(age.years);
  const first = Math.max(Math.min(...years.keys()), age.to - 19);
  const last = Math.min(Math.max(...years.keys(), age.to), now);
  const count = last - first + 1;
  const most = Math.max(...years.values());
  const bx = tall ? x : box.x + box.w * 0.54;
  const bw = tall ? box.w : box.w * 0.46;
  const top = tall ? y + small * 2 : H * 0.34;
  const base = tall ? H * 0.79 : H * 0.86;
  const step = Math.min(bw / count, small * 5);
  for (let i = 0; i < count; i++) {
    const year = first + i;
    const h = Math.max(4, (base - top) * ((years.get(year) || 0) / most) * ease(time, 0.8 + i * 0.05));
    g.fillStyle = year >= age.from && year <= age.to ? f.text : WR_SOFT;
    g.fillRect(bx + i * step, base - h, step * 0.8, h);
    if (count <= 12 || i % 3 === 0)
      plain(g, `’${String(year).slice(2)}`, bx + i * step, base + small * 0.35, step * (count <= 12 ? 1 : 3), small * 0.85, f.soft, {
        max: 1,
        fit: true,
      });
  }
}

// A clock of 24 hours: the longer the ray, the more music.
function wrClock(g, f, hours, peak) {
  const { box, W, H, tall, small, time } = f;
  const [cx, cy, R] = tall ? [W / 2, H * 0.29, W * 0.4] : [W * 0.76, H * 0.54, Math.min(H * 0.42, W * 0.21)];
  const most = Math.max(...hours);
  g.save();
  g.translate(cx, cy);
  g.rotate((1 - ease(time, 0, 1.6)) * -1.2);
  hours.forEach((ms, h) => {
    const beat = h === peak.h ? 1 + 0.02 * Math.sin(time * 2.4) : 1;
    const len = R * (0.07 + 0.55 * (ms / most) * ease(time, 0.1 + h * 0.03, 0.9)) * beat;
    g.save();
    g.rotate((h / 24) * Math.PI * 2);
    g.fillStyle = h === peak.h ? f.text : WR_SOFT;
    g.beginPath();
    g.roundRect(-R * 0.036, -R * 0.36 - len, R * 0.072, len, R * 0.036);
    g.fill();
    g.restore();
  });
  g.restore();
  for (const h of [0, 6, 12, 18]) {
    const q = (h / 24) * Math.PI * 2;
    const s = small * 0.8;
    plain(g, `${h} h`, cx + Math.sin(q) * R * 0.24 - s * 2, cy - Math.cos(q) * R * 0.24 - s * 0.6, s * 4, s, f.soft, {
      align: 'center',
      max: 1,
    });
  }
  const x = box.x;
  const w = tall ? box.w : W * 0.48 - x;
  let y = tall ? H * 0.49 : box.y;
  y += plain(g, t('wr.hour'), x, y, w, f.mid, f.soft, { show: ease(time, 0.1) }) + small * 0.7;
  y += bigLine(g, `${peak.h}:00`, x, y, w, H * (tall ? 0.09 : 0.25), f.text, { show: ease(time, 0.2) }).h + small * 1.1;
  const part = (h) => Math.floor(h / 6);
  const names = ['night', 'morning', 'afternoon', 'evening'];
  y += plain(g, t(`wr.${names[part(peak.h)]}`), x, y, w, f.mid, f.text, { weight: 800, show: ease(time, 0.6), max: 1 });
  y += plain(g, t('wr.hourSub', { d: dur(peak.ms), a: peak.h, b: peak.h + 1 }), x, y, w, small, f.soft, { show: ease(time, 0.8) });
  // how the day is shared out
  const sums = [0, 0, 0, 0];
  hours.forEach((ms, h) => (sums[part(h)] += ms));
  const all = sums.reduce((a, b) => a + b, 0);
  const top = y + small * 1.1;
  const rowH = Math.min((H * (tall ? 0.83 : 0.93) - top) / 4, small * 2.2);
  const nameW = small * 6.4;
  const barW = w - nameW - small * 3.4;
  [1, 2, 3, 0].forEach((p, i) => {
    const show = ease(time, 1 + i * 0.12);
    const py = top + i * rowH;
    const mine = p === part(peak.h) ? f.text : f.soft;
    plain(g, t(`wr.part.${names[p]}`), x, py + (rowH - small * 1.28) / 2, nameW, small * 0.95, mine, { weight: 700, show, max: 1 });
    g.fillStyle = mine;
    const len = Math.max(4, (barW * sums[p] * show) / Math.max(...sums));
    g.beginPath();
    g.roundRect(x + nameW, py + rowH * 0.3, len, rowH * 0.4, rowH * 0.2);
    g.fill();
    plain(g, pct(sums[p] / all), x + nameW + len + small * 0.6, py + (rowH - small * 1.28) / 2, small * 4, small * 0.95, mine, {
      weight: 800,
      show,
      max: 1,
    });
  });
}

function wrDay(g, f, { peaks, streak, dayTracks }) {
  const { box, H, tall, small, time } = f;
  const end = H * (tall ? 0.8 : 0.93);
  const w = tall ? box.w : box.w * 0.52;
  let y = box.y + plain(g, t('wr.bestDay'), box.x, box.y, w, f.mid, f.soft, { show: ease(time, 0.1) }) + small * 0.7;
  const date = fmtDate(`${peaks.day.d}T12:00:00`, { day: 'numeric', month: 'long' });
  y += bigText(g, date, box.x, y, w, H * (tall ? 0.16 : 0.36), f.text, { max: 2, show: ease(time, 0.2, 1) }) + small * 1.5;
  const facts = [
    [dur(peaks.day.ms), t('wr.thatDay')],
    [num(peaks.day.plays), t('wr.playsN', { n: peaks.day.plays })],
  ];
  if (streak.len > 1) facts.push([t('days', { n: streak.len }), t('wr.streak')]);
  figures(g, f, facts, box.x, y, w);
  const items = dayTracks.map((x) => ({ name: noVersion(x.name), image: x.image, note: t('plays', { n: x.plays }) }));
  if (tall) return strip(g, f, t('wr.daySongs'), items, box.x, y + small * 5, w, end - y - small * 5);
  const x = box.x + box.w * 0.6;
  const colW = box.w * 0.4;
  plain(g, t('wr.daySongs'), x, box.y + small * 1.2, colW, small, f.soft, { weight: 800, show: ease(time, 0.7) });
  const cell = (end - box.y - small * 3.4) / 4;
  items.forEach((it, i) => {
    const show = ease(time, 0.8 + i * 0.12);
    const py = box.y + small * 3.4 + i * cell;
    inRect(g, x, py, colW, cell, () => {
      g.translate(0, (1 - show) * cell);
      const size = cell * 0.88;
      art(g, it.image, it.name, x, py, size);
      const tx = x + size + small * 0.9;
      const tw = colW - size - small * 0.9;
      nameLine(g, it.name, tx, py + size * 0.2, tw, Math.min(size * 0.24, small * 1.1), f.text);
      plain(g, it.note, tx, py + size * 0.56, tw, small * 0.95, f.soft, { max: 1 });
    });
  });
}

// The two lists of the summary, numbered.
function wrRanks(g, f, head, items, x, y, w, row, caps, delay = 0) {
  plain(g, head, x, y, w, f.small, f.soft, { weight: 700, max: 1, show: ease(f.time, delay) });
  const top = y + f.small * 1.7;
  items.slice(0, 5).forEach((it, i) => {
    const show = ease(f.time, delay + 0.1 + i * 0.07);
    inRect(g, x - 2, top + i * row, w + 4, row, () => {
      g.translate(0, (1 - show) * row);
      const py = top + i * row + (row - caps) / 2;
      nameLine(g, String(i + 1), x, py, caps * 1.4, caps, f.soft);
      nameLine(g, noVersion(it.name), x + caps * 1.6, py, w - caps * 1.6, caps, f.text);
    });
  });
  return top + row * 5;
}
function wrSummaryFigures({ totals: tt, genres, age }) {
  return [
    [num(Math.round(tt.ms / 60000)), t('wr.minutes')],
    age ? [String(age.age), t('wr.ageIs')] : [num(tt.artists), t('wr.artistsN', { n: tt.artists })],
    genres.top[0] ? [genreName(genres.top[0].name), t('wr.genre')] : [num(tt.plays), t('wr.playsN', { n: tt.plays })],
    [num(tt.tracks), t('wr.songsHeard', { n: tt.tracks })],
  ];
}

// The summary as a vertical poster: one picture and two columns.
function wrPoster(g, f, d, title) {
  const { W, H, box, small } = f;
  const { tracks, artists } = d;
  const top = H * 0.375;
  const size = top * 0.78;
  if (artists[0]) art(g, artists[0].image, artists[0].name, (W - size) / 2, (top - size) / 2 + 44, size, true);
  let y = top + 56;
  y += bigLine(g, title, box.x, y, box.w, 92, f.text).h + 60;
  const gap = 44;
  const col = (box.w - gap) / 2;
  const right = box.x + col + gap;
  wrRanks(g, f, t('wr.topArtists'), artists, box.x, y, col, 59, 29);
  y = wrRanks(g, f, t('wr.topTracks'), tracks, right, y, col, 59, 29) + 42;
  wrSummaryFigures(d).forEach(([value, label], i) => {
    const x = i % 2 ? right : box.x;
    const py = y + Math.floor(i / 2) * 152;
    nameLine(g, value, x, py, col, 62, f.text);
    plain(g, label, x, py + 82, col, small * 0.9, f.soft, { max: 1 });
  });
}

// The end of the story: the same poster, lying down.
function wrSummary(g, f, d, title) {
  const { W, H, box, small, time } = f;
  const { tracks, artists } = d;
  const size = Math.min(W * 0.27, H * 0.5);
  const cx = box.x + size / 2;
  const pop = ease(time, 0.1, 0.9);
  const top = Math.max(70, H * 0.12);
  if (artists[0] && pop > 0) {
    const s = size * pop;
    art(g, artists[0].image, artists[0].name, cx - s / 2, H * 0.45 - s / 2, s, true);
  }
  const x = box.x + size + W * 0.045;
  const w = box.x + box.w - x;
  let y = top;
  y += bigLine(g, title, x, y, w, H * 0.12, f.text, { show: ease(time, 0.1) }).h + small * 1.6;
  const col = (w - small * 2) / 2;
  const bottom = H - Math.max(86, H * 0.13);
  const row = Math.min((bottom - y - small * 7.4) / 5, small * 2.1);
  wrRanks(g, f, t('wr.topArtists'), artists, x, y, col, row, row * 0.42, 0.3);
  y = wrRanks(g, f, t('wr.topTracks'), tracks, x + col + small * 2, y, col, row, row * 0.42, 0.4);
  figures(g, f, wrSummaryFigures(d), x, y + small * 1.6, w, { delay: 0.9 });
}

// The year is only said when it is not this one.
const firstDate = (ts) =>
  fmtDate(ts, { day: 'numeric', month: 'short', ...(new Date(ts).getFullYear() === new Date().getFullYear() ? {} : { year: 'numeric' }) });

// The list of screens that have enough data behind them. `guess` keeps what the user answered.
function wrScreens(d, label, whole, guess) {
  const { totals: tt, tracks, artists, albums, genres, peaks, age, song } = d;
  const list = [];
  const add = (id, chapter, draw, extra = {}) => list.push({ id, chapter, draw, secs: 9, light: WR_LIGHT[id], ...extra });
  // `wall` receives the canvas, the frame and the rectangle
  const count = (id, chapter, { wall, ...opts }) =>
    add(id, chapter, (g, f) => wrCount(g, f, { ...opts, wall: wall && ((...rect) => wall(g, f, ...rect)) }));
  const songNote = (x) => ({ name: noVersion(x.name), image: x.image, note: t('plays', { n: x.plays }) });

  add('cover', 'cover', (g, f) => wrCover(g, f, whole ? t('wr.coverAll') : t('wr.coverYear'), label, d), { hold: true });

  const minutes = Math.round(tt.ms / 60000);
  count('minutes', 'minutes', {
    value: minutes,
    label: t('wr.minutes'),
    above: t('wr.listened'),
    facts: [
      [num(tt.plays), t('wr.playsN', { n: tt.plays })],
      [num(tt.days), t('wr.daysN', { n: tt.days })],
      [dur(tt.ms / Math.max(1, tt.days)), t('wr.perDay')],
      ...(d.streak.len > 1 ? [[t('days', { n: d.streak.len }), t('wr.streak')]] : []),
    ].slice(0, 4),
  });
  if (minutes >= 120) {
    const text = minutes >= 2880 ? t('days', { n: Math.round(minutes / 1440) }) : t('hoursN', { n: Math.round(minutes / 60) });
    add('days', 'minutes', (g, f) => wrRepeat(g, f, t('wr.nonstop'), text), { secs: 8 });
  }

  if (genres.count) {
    const names = genres.top.map((x) => x.name);
    count('genres', 'genres', {
      value: genres.count,
      label: t('wr.genresN', { n: genres.count }),
      above: t('wr.through'),
      side: true,
      wall: (g, f, x, y, w, h) =>
        genreWall(g, names.slice(0, names.length < 6 ? 4 : names.length < 12 ? 6 : 12), x, y, w, h, names.length < 12 ? 2 : 3, f.time),
    });
    if (genres.top.length >= 3) {
      const items = genres.top.slice(0, 5).map((x) => ({
        key: x.name,
        name: genreName(x.name),
        note: x.artists.join(', '),
        figure: [dur(x.ms, x.ms > 36e6), t('plays', { n: x.plays })],
      }));
      add('topGenres', 'genres', (g, f) => wrTop(g, f, { title: t('wr.yourGenres'), pictures: false, items }), { secs: 11 });
    }
  }

  if (age) {
    add('ageAsk', 'age', (g, f) => wrQuestion(g, f, t('wr.ageAsk')), {
      ask: 'age',
    });
    add('age', 'age', (g, f) => wrAge(g, f, age, guess.age, f.tall), { secs: 12 });
  }

  const titles = tracks.map((x) => noVersion(x.name));
  count('tracks', 'tracks', {
    value: tt.tracks,
    label: t('wr.tracksN', { n: tt.tracks }),
    above: t('wr.played'),
    facts: [
      [(tt.plays / Math.max(1, tt.tracks)).toLocaleString(I18N.locale, { maximumFractionDigits: 1 }), t('wr.perSong')],
      ...(peaks.loop?.n > 1 ? [[t('times', { n: peaks.loop.n }), t('wr.loop')]] : []),
    ],
    wall: (g, f, x, y, w, h) => titleWall(g, titles, x, y, w, h, f.tall ? 6 : 3, f.time, f.text),
  });
  if (tracks.length >= 3) add('guessTrack', 'tracks', (g, f) => wrQuestion(g, f, t('wr.guessTrack')), { ask: 'track' });
  if (tracks[0]) {
    const { name, image, plays, ms, album } = tracks[0];
    const others = tracks.slice(1, 5).map(songNote);
    add(
      'track',
      'tracks',
      (g, f) =>
        wrHero(g, f, {
          name: noVersion(name),
          image,
          lead: t('wr.track'),
          note: [shortList(tracks[0].artists), album && album.toLowerCase() !== name.toLowerCase() ? album : '']
            .filter(Boolean)
            .join(' · '),
          facts: [
            [num(plays), t('wr.playsN', { n: plays })],
            [dur(ms), t('wr.ofListening')],
            [firstDate(song?.first || Date.now()), t('wr.firstTime')],
          ],
          more: others.length ? { title: t('wr.then'), items: others } : null,
        }),
      { secs: 10 },
    );
  }
  if (tracks.length >= 5) {
    const items = tracks.slice(0, 5).map((x) => ({
      name: noVersion(x.name),
      image: x.image,
      note: shortList(x.artists),
      brief: t('plays', { n: x.plays }),
      figure: [num(x.plays), t('wr.playsN', { n: x.plays })],
    }));
    add('topTracks', 'tracks', (g, f) => wrTop(g, f, { title: t('wr.topTracks'), items }), { secs: 11 });
  }

  if (albums[0]) {
    count('albums', 'albums', {
      value: tt.albums,
      label: t('wr.albumsN', { n: tt.albums }),
      above: t('wr.through'),
      side: true,
      wall: (g, f, x, y, w, h) => coverWall(g, albums, x, y, w, h, f.tall ? 4 : 3, f.time),
    });
    const { name, image, ms, plays, tracks: n } = albums[0];
    const others = albums.slice(1, 5).map((x) => ({ name: x.name, image: x.image, note: dur(x.ms) }));
    add(
      'album',
      'albums',
      (g, f) =>
        wrHero(g, f, {
          name,
          image,
          lead: t('wr.album'),
          note: shortList(albums[0].artists),
          facts: [
            [dur(ms), t('wr.ofListening')],
            [num(plays), t('wr.playsN', { n: plays })],
            [num(n), t('wr.songsHeard', { n })],
          ],
          more: others.length ? { title: t('wr.then'), items: others } : null,
        }),
      { secs: 11 },
    );
  }

  count('artists', 'artists', {
    value: tt.artists,
    label: t('wr.artistsN', { n: tt.artists }),
    above: t('wr.with'),
    facts: [
      ...(d.newArtists && d.newArtists < tt.artists
        ? [[num(d.newArtists), t('wr.newOnes')]]
        : [[num(artists.filter((x) => x.plays > 4).length), t('wr.regulars')]]),
      ...(artists[0] ? [[pct(artists[0].ms / tt.ms), t('wr.forOne')]] : []),
    ],
    wall: (g, f, x, y, w, h) => coverWall(g, artists, x, y, w, h, f.tall ? 4 : 2, f.time, { round: true }),
  });
  if (artists.length >= 3) add('guessArtist', 'artists', (g, f) => wrQuestion(g, f, t('wr.guessArtist')), { ask: 'artist' });
  if (artists[0]) {
    const { name, image, plays, ms, tracks: n } = artists[0];
    add(
      'artist',
      'artists',
      (g, f) =>
        wrHero(g, f, {
          name,
          image,
          round: true,
          lead: t('wr.artist'),
          note: t('wr.share', { pct: pct(ms / tt.ms) }),
          facts: [
            [dur(ms), t('wr.ofListening')],
            [num(plays), t('wr.playsN', { n: plays })],
            [num(n), t('wr.songsHeard', { n })],
          ],
          more: d.artistTracks.length ? { title: t('wr.artistSongs'), items: d.artistTracks.map(songNote) } : null,
        }),
      { secs: 11 },
    );
  }
  if (artists.length >= 5) {
    const items = artists.slice(0, 5).map((x) => ({
      name: x.name,
      image: x.image,
      note: [t('plays', { n: x.plays }), ...(x.genres || []).slice(0, 2).map(genreName)].join(' · '),
      figure: [dur(x.ms), t('wr.ofListening')],
    }));
    add('topArtists', 'artists', (g, f) => wrTop(g, f, { title: t('wr.topArtists'), round: true, items }), { secs: 11 });
  }

  if (peaks.hour) add('hour', 'moment', (g, f) => wrClock(g, f, d.hours, peaks.hour), { secs: 11 });
  if (peaks.day) add('day', 'moment', (g, f) => wrDay(g, f, d), { secs: 11 });
  add(
    'summary',
    'summary',
    (g, f) =>
      f.tall
        ? wrPoster(g, f, d, whole ? t('wr.coverAll') : t('wr.coverYear'))
        : wrSummary(g, f, d, whole ? t('wr.coverAll') : t('wr.coverYear')),
    { hold: true },
  );
  return list;
}

// A still, vertical version of any screen, with Sonar's mark near the bottom.
function wrStill(screen) {
  const canvas = document.createElement('canvas');
  canvas.width = 1080;
  canvas.height = 1920;
  const g = canvas.getContext('2d');
  const f = wrFrame(g, 1080, 1920, 26, screen.chapter, screen.light);
  screen.draw(g, f);
  const { text } = f;
  const x = 84; // the left edge of every text
  const y = 1650;
  // over a wall of covers it needs its own ground
  if (['genres', 'tracks', 'albums', 'artists'].includes(screen.id)) {
    g.fillStyle = f.ground;
    g.beginPath();
    g.roundRect(x - 34, y - 26, 284, 108, 54);
    g.fill();
  }
  g.strokeStyle = text;
  g.fillStyle = text;
  g.lineWidth = 7;
  g.beginPath();
  g.arc(x + 32, y + 27, 9, 0, 7);
  g.fill();
  for (const start of [Math.PI * 0.75, -Math.PI * 0.25]) {
    g.beginPath();
    g.arc(x + 32, y + 27, 27, start, start + Math.PI / 2);
    g.stroke();
  }
  plain(g, 'Sonar', x + 80, y, 300, 44, text, { weight: 800 });
  return canvas;
}
