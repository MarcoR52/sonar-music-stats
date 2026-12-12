// Genres have no picture of their own, so Sonar draws one. Each family of styles has its pattern, and the name decides
// the tone and the details: a genre always gets the same cover, and related genres look related without being equal.
const FAMILIES = [
  // [pattern, base hue, hue range, names]. The first match wins.
  ['stripes', 8, 34, /rock|metal|punk|grunge|indie|shoegaze|emo\b|hardcore/],
  ['curves', 282, 44, /r&b|soul|funk|gospel|blues|disco/],
  [
    'waves',
    26,
    36,
    /latin|reggaet|urbano|bachata|salsa|merengue|cumbia|dembow|corrido|flamenco|bossa|samba|tango|afrobeat|reggae|dancehall/,
  ],
  ['blocks', 214, 34, /hip.?hop|rap|trap|drill|grime|phonk|boom bap/],
  ['beats', 178, 54, /garage|bass|house|techno|trance|electro|edm|dance|dubstep|jungle|break|club|ambient|idm|synth|2-step|rave/],
  ['circles', 330, 44, /pop/],
];

function genreArt(name) {
  let seed = 2166136261;
  for (const ch of name) seed = Math.imul(seed ^ ch.codePointAt(0), 16777619) >>> 0;
  const rnd = () => {
    seed = (seed + 0x6d2b79f5) >>> 0;
    let x = Math.imul(seed ^ (seed >>> 15), seed | 1);
    x ^= x + Math.imul(x ^ (x >>> 7), x | 61);
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
  const between = (a, b) => a + rnd() * (b - a);
  const f = (n) => n.toFixed(1);
  rnd();
  const [pattern, base, range] = FAMILIES.find(([, , , names]) => names.test(name)) || ['rings', 70, 90];
  const hue = Math.round(base + between(-range / 2, range / 2) + 360) % 360;
  const tone = (light, sat = 38) => `hsl(${hue} ${sat}% ${light}%)`;
  const [dark, mid, light] = [tone(between(19, 25)), tone(between(38, 44)), tone(between(64, 70), 46)];

  // Drawn on a 56 × 56 square.
  const shapes = {
    // fast, cut-up rhythm bars
    beats: () => {
      const n = 6 + Math.floor(rnd() * 3);
      const step = 44 / n;
      return Array.from({ length: n }, (_, i) => {
        const h = between(10, 42);
        const x = 6 + i * step;
        const cut = between(0.3, 0.7) * h;
        const bar = (y, height, fill) =>
          `<rect x="${f(x)}" y="${f(y)}" width="${f(step - 2)}" height="${f(Math.max(height, 2))}" fill="${fill}"/>`;
        return bar(28 - h / 2, cut - 1, light) + bar(28 - h / 2 + cut + 1, h - cut - 1, mid);
      }).join('');
    },
    // two or three soft overlapping circles
    circles: () =>
      [mid, light, mid]
        .slice(0, rnd() < 0.5 ? 2 : 3)
        .map(
          (fill, i) =>
            `<circle cx="${f(between(12, 44))}" cy="${f(between(12, 44))}" r="${f([between(18, 23), between(9, 13), between(5, 8)][i])}" fill="${fill}"/>`,
        )
        .join(''),
    // heavy stacked blocks
    blocks: () => {
      let out = '';
      for (let y = 0; y < 4; y++) {
        const split = Math.round(between(1, 3)) * 14;
        out += `<rect x="0" y="${y * 14}" width="${split - 1}" height="13" fill="${rnd() < 0.5 ? mid : light}"/>`;
        if (rnd() < 0.6) out += `<rect x="${split}" y="${y * 14}" width="${56 - split}" height="13" fill="${mid}" opacity=".5"/>`;
      }
      return out;
    },
    // rolling waves
    waves: () => {
      const amp = between(3, 7);
      const len = between(13, 22);
      const phase = between(0, len * 2);
      return [12, 22, 32, 42]
        .map((y, i) => {
          let d = `M${f(-phase)} ${y} q${f(len / 2)} ${f(-amp * 2)} ${f(len)} 0`;
          for (let x = len; x < 56 + phase + len; x += len) d += ` t${f(len)} 0`;
          return `<path d="${d}" fill="none" stroke="${i % 2 ? light : mid}" stroke-width="4"/>`;
        })
        .join('');
    },
    // slow, wide curves
    curves: () =>
      [mid, light]
        .map((fill, i) => {
          const y = [between(16, 26), between(34, 44)][i];
          return `<path d="M0 ${f(y)} C${f(between(12, 22))} ${f(y - between(8, 20))} ${f(between(34, 44))} ${f(y + between(8, 18))} 56 ${f(y - between(0, 10))} V56 H0Z" fill="${fill}"/>`;
        })
        .join(''),
    // diagonal lines of uneven weight
    stripes: () => {
      let out = '';
      for (let x = -56; x < 60;) {
        const w = between(3, 10);
        out += `<path d="M${f(x)} 56 L${f(x + 56)} 0 h${f(w)} L${f(x + w)} 56Z" fill="${rnd() < 0.5 ? mid : light}"/>`;
        x += w + between(4, 9);
      }
      return out;
    },
    // everything else: rings, like a record
    rings: () => {
      const x = between(16, 40);
      const y = between(16, 40);
      return [34, 25, 16, 7].map((r, i) => `<circle cx="${f(x)}" cy="${f(y)}" r="${r}" fill="${[mid, dark, light, dark][i]}"/>`).join('');
    },
  };
  return `<svg class="cover" viewBox="0 0 56 56" style="background:${dark}" aria-hidden="true">${shapes[pattern]()}</svg>`;
}
