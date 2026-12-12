// Drawing tools of Wrapped (the screens are in wrapped-screens.js and the player in wrapped.js).
// Everything is painted on a canvas in any size, so the same code makes the moving story (landscape, inside the app)
// and the still image to share (1080 × 1920). The light behind is in wrapped-glow.js.

const WR_FONT = '"Segoe UI Black", "Segoe UI Variable Display", "Segoe UI", sans-serif';
const WR_TEXT = '"Segoe UI Variable Display", "Segoe UI", system-ui, sans-serif';
// Each chapter: ground, the colour of its letters and the light behind (see wrapped-glow.js).
const WR_INKS = { violet: '#a7a0ff', coral: '#ff9384', lime: '#ccf566' };
const WR_SOFT = '#f3f1fa'; // secondary texts
const WR_COLORS = Object.fromEntries(
  Object.entries({
    cover: 'violet',
    minutes: 'lime',
    genres: 'coral',
    age: 'violet',
    tracks: 'coral',
    albums: 'lime',
    artists: 'violet',
    moment: 'lime',
    summary: 'violet',
  }).map(([chapter, ramp]) => [chapter, ['#101012', WR_INKS[ramp], ramp]]),
);

const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
// 0 → 1 from `delay` on, in seconds, fast at first and settling at the end
const ease = (time, delay = 0, length = 0.7) => 1 - (1 - clamp((time - delay) / length)) ** 4;
const familyOf = (genre) => FAMILIES.find(([, , , names]) => names.test(genre || ''))?.[0] || 'rings';

// ---------- type ----------
// Huge letters are drawn as outlines at their final size, never as a stretched picture, so they stay sharp.
const WR_EM = 100;
const wrSizes = new Map();
const wrProbe = document.createElement('canvas').getContext('2d');
function inkSize(text) {
  let m = wrSizes.get(text);
  if (!m) {
    wrProbe.font = `900 ${WR_EM}px ${WR_FONT}`;
    const b = wrProbe.measureText(text);
    m = { left: b.actualBoundingBoxLeft, up: b.actualBoundingBoxAscent };
    m.width = Math.max(1, m.left + b.actualBoundingBoxRight);
    m.height = Math.max(1, m.up + b.actualBoundingBoxDescent);
    wrSizes.set(text, m);
  }
  return m;
}
// Draws the text with its ink filling exactly a box.
function outline(g, text, x, y, sx, sy, color) {
  const m = inkSize(text);
  g.save();
  g.translate(x + m.left * sx, y + m.up * sy);
  g.scale(sx, sy);
  g.font = `900 ${WR_EM}px ${WR_FONT}`;
  g.textBaseline = 'alphabetic';
  g.textAlign = 'left';
  g.fillStyle = color;
  g.fillText(text, 0, 0);
  g.restore();
}
// One line of huge type that fills a box: it can be stretched, but only `wide` or `tall` times its natural
// proportions. It rises from its baseline as `show` goes 0 → 1. Returns its size.
function bigLine(g, text, x, y, w, h, color, { show = 1, align = 'left', wide = 1.15, tall = 1.2 } = {}) {
  text = String(text);
  const m = inkSize(text);
  let sx = w / m.width;
  let sy = h / m.height;
  if (sx > sy * wide) sx = sy * wide;
  if (sy > sx * tall) sy = sx * tall;
  const dw = m.width * sx;
  const dh = m.height * sy;
  if (show <= 0) return { w: dw, h: dh };
  const x0 = align === 'center' ? x + (w - dw) / 2 : align === 'right' ? x + w - dw : x;
  inRect(g, x0 - 4, y - 4, dw + 8, dh + 8, () => outline(g, text, x0, y + (1 - show) * dh, sx, sy, color));
  return { w: dw, h: dh };
}

// The beginning of a text that fits in a width (in ems), with an ellipsis. It never splits an emoji or an accent.
const wrLetters = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
const wrCuts = new Map();
function cutInk(text, width) {
  const key = `${Math.round(width)}|${text}`;
  if (!wrCuts.has(key)) {
    if (wrCuts.size > 500) wrCuts.clear();
    const letters = [...wrLetters.segment(text)].map((x) => x.segment);
    let n = letters.length;
    const cut = () => `${letters.slice(0, n).join('').trimEnd()}…`;
    while (n > 1 && inkSize(cut()).width > width) n--;
    wrCuts.set(key, cut());
  }
  return wrCuts.get(key);
}
// A line for lists: every name with the same height of capitals, whatever its letters. Long ones are narrowed a little,
// then reduced down to a readable size and, as a last resort, cut. Returns its width.
function nameLine(g, text, x, y, w, caps, color, { narrow = 0.78, least = 0.7 } = {}) {
  text = String(text);
  const whole = caps / inkSize('H').height;
  let size = whole;
  let sx = Math.min(size, w / inkSize(text).width);
  if (sx < size * narrow) size = sx / narrow;
  if (size < whole * least) {
    size = whole * least;
    sx = size * narrow;
    text = cutInk(text, w / sx);
  }
  const m = inkSize(text);
  outline(g, text, x, y + caps / 2 + (inkSize('H').height * size) / 2 - m.up * size, sx, size, color);
  return m.width * sx;
}

// Splits words into n lines of similar length.
function balance(words, n) {
  if (n === 1) return [words.join(' ')];
  let best = null;
  for (let i = 1; i <= words.length - n + 1; i++) {
    const lines = [words.slice(0, i).join(' '), ...balance(words.slice(i), n - 1)];
    const longest = Math.max(...lines.map((l) => l.length));
    if (!best || longest < best.longest) best = { longest, lines };
  }
  return best.lines;
}

// The same as bigLine, with the number of lines (up to `max`) that fills the box best. Returns the height it takes.
function bigText(g, text, x, y, w, h, color, { max = 2, show = 1, wide = 1.15, tall = 1.2, ...opts } = {}) {
  const words = String(text).split(/\s+/);
  const gap = max > 2 ? 0.26 : 0.14;
  let best = null;
  for (let n = 1; n <= Math.min(max, words.length); n++) {
    const lines = balance(words, n);
    const lineH = h / (n + (n - 1) * gap);
    let area = 0;
    for (const l of lines) {
      const m = inkSize(l);
      const lh = Math.min(lineH, (w / m.width) * m.height * tall);
      area += lh * Math.min(w, (lh / m.height) * m.width * wide);
    }
    if (!best || area > best.area) best = { area, lines, lineH };
  }
  let at = y;
  best.lines.forEach((l, i) => {
    const r = bigLine(g, l, x, at, w, best.lineH, color, { ...opts, wide, tall, show: clamp(show * (1 + i * 0.25) - i * 0.25) });
    at += r.h + r.h * gap;
    best.last = r.h * gap;
  });
  return at - y - best.last;
}

function clipLine(g, text, w) {
  if (g.measureText(text).width <= w) return text;
  let s = text;
  while (s.length > 1 && g.measureText(`${s}…`).width > w) s = s.slice(0, -1);
  return `${s.trimEnd()}…`;
}
// Plain text with line breaks, up to `max` lines. Returns the height it takes.
function plain(g, text, x, y, w, size, color, { weight = 600, show = 1, max = 4, align = 'left', fit = false } = {}) {
  g.save();
  g.font = `${weight} ${size}px ${WR_TEXT}`;
  if (fit) {
    // a little smaller before being cut
    size *= clamp((w * 0.97) / g.measureText(text).width, 0.72, 1);
    g.font = `${weight} ${size}px ${WR_TEXT}`;
  }
  const lines = [];
  for (const word of String(text).split(/\s+/)) {
    const next = lines.length ? `${lines.at(-1)} ${word}` : word;
    if (lines.length && (lines.length === max || g.measureText(next).width <= w)) lines[lines.length - 1] = next;
    else lines.push(word);
  }
  const lh = size * 1.28;
  if (show > 0) {
    g.beginPath();
    g.rect(x - size, y - size * 0.2, w + size * 2, lines.length * lh + size * 0.3);
    g.clip();
    g.fillStyle = color;
    g.textBaseline = 'top';
    g.textAlign = align;
    const ax = align === 'center' ? x + w / 2 : align === 'right' ? x + w : x;
    lines.forEach((l, i) => g.fillText(clipLine(g, l, w), ax, y + i * lh + (1 - show) * lines.length * lh));
  }
  g.restore();
  return lines.length * lh;
}

// Artwork: loaded once through Sonar itself, so the canvas can be exported. `big` asks for its high resolution version.
const wrArt = new Map();
let wrArtLoaded = () => {}; // the player repaints when a picture arrives
function loadArt(url, big = false) {
  const key = big ? `big ${url}` : url;
  if (!url || wrArt.has(key)) return;
  const img = new Image();
  img.onload = () => wrArtLoaded();
  img.src = `/art?u=${encodeURIComponent(url)}${big ? '&big' : ''}`;
  wrArt.set(key, img);
}
const ready = (img) => img?.complete && img.naturalWidth;
function art(g, url, name, x, y, size, round = false) {
  const big = wrArt.get(`big ${url}`);
  const img = ready(big) ? big : wrArt.get(url);
  g.save();
  g.beginPath();
  if (round) g.arc(x + size / 2, y + size / 2, size / 2, 0, 7);
  else g.rect(x, y, size, size);
  g.clip();
  if (ready(img)) {
    const side = Math.min(img.naturalWidth, img.naturalHeight);
    g.imageSmoothingQuality = 'high';
    g.drawImage(img, (img.naturalWidth - side) / 2, (img.naturalHeight - side) / 2, side, side, x, y, size, size);
  } else {
    g.fillStyle = `hsl(${hue(name)} 42% 74%)`;
    g.fillRect(x, y, size, size);
    bigLine(g, initial(name), x + size * 0.3, y + size * 0.28, size * 0.4, size * 0.44, '#111111', { align: 'center' });
  }
  g.restore();
}

// ---------- pieces made of the user's own music ----------
const inRect = (g, x, y, w, h, draw) => {
  g.save();
  g.beginPath();
  g.rect(x, y, w, h);
  g.clip();
  draw();
  g.restore();
};

// A wall of covers or artist photos that slides slowly, each line in the opposite direction to its neighbours.
function coverWall(g, items, x, y, w, h, lines, time, { round = false, ground } = {}) {
  const across = w > h; // the lines run along the long side
  const gap = round ? 0.1 : 0.06;
  const size = (across ? h : w) / lines;
  const long = (across ? w : h) + size;
  const per = Math.max(Math.ceil(long / size) + 1, Math.ceil(items.length / lines));
  inRect(g, x, y, w, h, () => {
    if (ground) {
      g.fillStyle = ground;
      g.fillRect(x, y, w, h);
    }
    for (let l = 0; l < lines; l++) {
      const shift = (time * size * 0.09 * (l % 2 ? 1 : -1) + l * size * 0.4) % (per * size);
      for (let i = 0; i < per; i++) {
        let along = (((i * size + shift) % (per * size)) + per * size) % (per * size);
        along -= size;
        if (along > long) continue;
        const it = items[(l + i * lines) % items.length];
        const px = across ? x + along : x + l * size;
        const py = across ? y + l * size : y + along;
        art(g, it.image, it.name, px + (gap * size) / 2, py + (gap * size) / 2, size * (1 - gap), round);
      }
    }
  });
}

// Lines of titles that run across the screen, each dimmer than the one above.
function titleWall(g, names, x, y, w, h, lines, time, color) {
  const lineH = h / lines;
  inRect(g, x, y, w, h, () => {
    for (let l = 0; l < lines; l++) {
      const mine = names.filter((_, i) => i % lines === l);
      if (!mine.length) continue;
      const caps = lineH * 0.46;
      const k = caps / inkSize('H').height;
      const space = caps * 0.9;
      const total = mine.reduce((sum, n) => sum + inkSize(n).width * k + space, 0);
      let px = x - ((time * caps * (0.4 + l * 0.08)) % total);
      if (l % 2) px = x - total + ((time * caps * 0.45) % total);
      g.globalAlpha = 1 - (l / lines) * 0.75;
      for (let i = 0; px < x + w; i++) {
        const n = mine[i % mine.length];
        const wide = inkSize(n).width * k;
        if (px + wide > x) nameLine(g, n, px, y + l * lineH + (lineH - caps) / 2, wide + 1, caps, i % 2 ? WR_SOFT : color);
        px += wide + space;
      }
    }
  });
}

// The light of a genre: its family decides the kind and its place in the list, the colours.
const WR_LIGHTS = {
  circles: { kind: 'pulse', from: [0.5, 0.5], to: [0.5, 1.6], reach: 1.3 },
  rings: { kind: 'pulse', from: [0.2, 0.1], to: [0.9, 1.1], reach: 1.2 },
  waves: { kind: 'ribbon', from: [0, 0.6], to: [1, 0.4], reach: 1.5 },
  curves: { kind: 'ribbon', from: [0, 1], to: [1, 0], reach: 1.8 },
  beats: { kind: 'rays', from: [0.5, 1.1] },
  stripes: { kind: 'rays', from: [-0.1, -0.1] },
  blocks: { kind: 'horizon', from: [0.5, 0.25], reach: 0.7 },
};
function genreTile(g, name, i, x, y, w, h, time) {
  const ramp = Object.keys(GLOW_RAMPS)[i % 3];
  glow(g, { ...WR_LIGHTS[familyOf(name)], ramp, seed: i * 1.7 }, x, y, w, h, time * 1.3 + i * 5);
}
function genreWall(g, names, x, y, w, h, cols, time) {
  const rows = Math.ceil(names.length / cols);
  const gap = Math.min(w, h) * 0.012;
  const tw = w / cols;
  const th = h / rows;
  names.forEach((name, i) => {
    const px = x + (i % cols) * tw;
    const py = y + Math.floor(i / cols) * th;
    const last = i === names.length - 1 ? x + w - px : tw; // the last one closes the row
    const show = ease(time, 0.2 + i * 0.07, 0.7);
    const color = Object.keys(GLOW_RAMPS)[(i + Math.floor(i / cols)) % 3];
    inRect(g, px + gap, py + gap, last - gap, th - gap, () => {
      g.translate(0, (1 - show) * th);
      const bar = Math.min(th * 0.34, 74);
      genreTile(g, name, i + Math.floor(i / cols), px + gap, py + gap, last - gap, th - gap - bar, time);
      g.fillStyle = '#1c1c20';
      g.fillRect(px + gap, py + th - bar, last - gap, bar);
      nameLine(g, genreName(name), px + gap + bar * 0.35, py + th - bar * 0.68, last - gap - bar * 0.7, bar * 0.36, WR_INKS[color], {
        narrow: 0.72,
        least: 0.6,
      });
    });
  });
}

// Up to four covers with their name and a note, in two columns.
function strip(g, f, title, items, x, y, w, h, { round = false, delay = 0.9 } = {}) {
  const { small, text, soft, time } = f;
  const head = plain(g, title, x, y, w, small, soft, { weight: 800, show: ease(time, delay), max: 1 }) + small * 0.5;
  const rows = Math.ceil(items.length / 2);
  const cell = Math.min((h - head) / rows, small * 4.6);
  const size = cell * 0.86;
  const colW = w / 2;
  items.forEach((it, i) => {
    const show = ease(time, delay + 0.1 + i * 0.1);
    if (show <= 0) return;
    const px = x + (i % 2) * colW;
    const py = y + head + Math.floor(i / 2) * cell;
    inRect(g, px, py, colW, cell, () => {
      g.translate(0, (1 - show) * cell);
      art(g, it.image, it.name, px, py, size, round);
      const tx = px + size + small * 0.7;
      const tw = colW - size - small * 1.4;
      const line = Math.min(small * 0.94, size * 0.36);
      plain(g, it.name, tx, py + size / 2 - line * 1.24, tw, line, text, { weight: 800, max: 1 });
      plain(g, it.note, tx, py + size / 2 + line * 0.04, tw, line * 0.92, soft, { max: 1, fit: true });
    });
  });
  return head + rows * cell;
}

// Figures side by side: the number and, under it, what it is.
function figures(g, f, items, x, y, w, { delay = 0.8, per = items.length } = {}) {
  const { small, text, soft, time } = f;
  const colW = w / per;
  const caps = small * 1.5;
  items.forEach(([value, label], i) => {
    const show = ease(time, delay + i * 0.12);
    if (show <= 0) return;
    const px = x + (i % per) * colW;
    const py = y + Math.floor(i / per) * small * 4;
    inRect(g, px, py - 2, colW, small * 3.8, () => {
      g.translate(0, (1 - show) * small * 3.8);
      nameLine(g, value, px, py, colW - small * 1.1, caps, text, { least: 0.5 }); // a figure is never cut
      plain(g, label, px, py + caps + small * 0.35, colW - small * 0.5, small * 0.92, soft, { max: 1, fit: true });
    });
  });
}
