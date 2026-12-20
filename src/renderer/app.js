// Sonar — interface. No dependencies: hash routes, SVG charts (charts.js) and texts from i18n.js.
const $ = (s, el = document) => el.querySelector(s);
const app = $('#app');
const DAY = 86400000;
const t = (k, v) => I18N.t(k, v);
const nf = () => new Intl.NumberFormat(I18N.locale);
const num = (v) => nf().format(v);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const api = async (path, opts) => {
  const r = await fetch(path, opts);
  const j = await r.json();
  if (!r.ok) throw Object.assign(new Error(j.error || r.statusText), { code: j.code });
  return j;
};

// ---------- formatting ----------
const hours = (ms) => ms / 3600000;
function dur(ms, short = false) {
  const m = Math.round(ms / 60000);
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60),
    r = m % 60;
  if (h >= 100 || short) return `${num(Math.round(m / 60))} h`;
  return r ? `${h} h ${r} min` : `${h} h`;
}
// The long form of a time, only when it says more than the short one
const exact = (ms) => (dur(ms) === dur(ms, true) ? '' : dur(ms));
const fmtDate = (d, o = { day: 'numeric', month: 'short', year: 'numeric' }) => new Date(d).toLocaleDateString(I18N.locale, o);
const fmtDay = (iso) => fmtDate(new Date(`${iso}T12:00:00`), { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
const fmtMonth = (k) => new Date(`${k}-01T12:00:00`).toLocaleDateString(I18N.locale, { month: 'short', year: '2-digit' });
const fmtTime = (d) => new Date(d).toLocaleTimeString(I18N.locale, { hour: '2-digit', minute: '2-digit' });
const fmtDateTime = (d, o = { dateStyle: 'medium', timeStyle: 'short' }) => new Date(d).toLocaleString(I18N.locale, o);
const pct = (v, d = 0) =>
  v == null ? '—' : new Intl.NumberFormat(I18N.locale, { style: 'percent', maximumFractionDigits: d, minimumFractionDigits: d }).format(v);
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
// "Your December 2026" in English, "Tu diciembre de 2026" in Spanish
const inline = (s) => (I18N.lang === 'es' ? s.toLowerCase() : s);
// Spanish contractions: "frente a el mes" → "frente al mes"
const contract = (s) => (I18N.lang === 'es' ? s.replace(/\ba el\b/g, 'al').replace(/\bde el\b/g, 'del') : s);

function delta(cur, prev, label) {
  if (!prev) return contract(`<span>${t('delta.none', { label: esc(label) })}</span>`);
  const d = (cur - prev) / prev;
  if (Math.abs(d) < 0.005) return contract(`<span>${t('delta.same', { label: esc(label) })}</span>`);
  return contract(
    `<span class="${d > 0 ? 'up' : 'down'}">${d > 0 ? '+' : '−'}${pct(Math.abs(d))}</span> ${t('delta.vs', { label: esc(label) })}`,
  );
}

// ---------- artwork with fallback ----------
function hue(s) {
  let h = 0;
  for (const c of String(s)) h = (h * 31 + c.charCodeAt(0)) % 360;
  return h;
}
// The letter of a name without picture: its first letter or digit, or its first symbol (an emoji is one symbol).
function initial(name) {
  const plain = String(name || '?').replace(/^(the|los|las|el|la)\s+/i, '');
  return (plain.match(/[\p{L}\p{N}]/u)?.[0] || [...plain][0] || '?').toUpperCase();
}
function cover(img, name, round = false) {
  if (img) return `<img class="cover${round ? ' round' : ''}" src="${esc(img)}" alt="" loading="lazy">`;

  return `<div class="cover ph${round ? ' round' : ''}" style="background:hsl(${hue(name)} 42% 74%)" aria-hidden="true">${esc(initial(name))}</div>`;
}
// "New Slang - 2021 Remaster" → "New Slang": the edition is only said on the page of the song.
const songName = (n) =>
  String(n).replace(/\s*[-–([]\s*(\d{4}\s+)?(digital(ly)?\s+)?remaster(ed|izado|izada)?(\s+\d{4})?(\s+version)?\s*[)\]]?\s*$/i, '') ||
  String(n);
const artistHref = (a) => `#/artist/${encodeURIComponent(a)}`;
const trackHref = (tr, a) => `#/track/${encodeURIComponent(a)}/${encodeURIComponent(tr)}`;

// ---------- period ----------
let saved = null;
try {
  saved = JSON.parse(localStorage.getItem('sonar-period'));
} catch {
  // damaged: the default period
}
const state = {
  unit: saved?.unit || 'month',
  offset: 0,
  from: saved?.from || null,
  to: saved?.to || null,
  by: 'ms',
  tab: 'artists',
  bounds: null,
  settings: null,
};
const UNITS = ['week', 'month', 'year', 'all', 'custom'];

function range(unit = state.unit, offset = state.offset) {
  const now = new Date();
  let a, b;
  if (unit === 'week') {
    a = new Date(now);
    a.setHours(0, 0, 0, 0);
    a.setDate(a.getDate() - ((a.getDay() + 6) % 7) + offset * 7);
    b = new Date(a);
    b.setDate(b.getDate() + 7);
  } else if (unit === 'month') {
    a = new Date(now.getFullYear(), now.getMonth() + offset, 1);
    b = new Date(a.getFullYear(), a.getMonth() + 1, 1);
  } else if (unit === 'year') {
    a = new Date(now.getFullYear() + offset, 0, 1);
    b = new Date(a.getFullYear() + 1, 0, 1);
  } else if (unit === 'custom' && state.from && state.to) {
    a = new Date(`${state.from}T00:00:00`);
    b = new Date(`${state.to}T00:00:00`);
    b.setDate(b.getDate() + 1);
  } else {
    a = new Date(state.bounds?.first || Date.now() - 365 * DAY);
    a.setHours(0, 0, 0, 0);
    b = new Date(Date.now() + 1);
  }
  return { from: a.getTime(), to: Math.min(b.getTime(), Date.now() + 1), end: b.getTime() };
}
function rangeLabel(unit = state.unit, offset = state.offset) {
  const { from, end } = range(unit, offset);
  if (unit === 'week') {
    const last = new Date(end - DAY);
    return offset === 0
      ? t('period.thisWeek')
      : offset === -1
        ? t('period.lastWeek')
        : `${fmtDate(from, { day: 'numeric', month: 'short' })} – ${fmtDate(last)}`;
  }
  if (unit === 'month') return cap(fmtDate(from, { month: 'long', year: 'numeric' }));
  if (unit === 'year') return String(new Date(from).getFullYear());
  if (unit === 'custom') return state.from ? `${fmtDate(from)} – ${fmtDate(end - DAY)}` : t('period.pickRange');
  return t('period.all');
}
const prevLabel = () => t(`period.prev.${state.unit}`);

function periodControls() {
  const nav = state.unit !== 'all' && state.unit !== 'custom';
  // The selector goes last, against the right edge: what changes with each mode grows to its left and never moves it.
  return `<div class="controls period">
    ${
      nav
        ? `<button class="btn icon" data-shift="-1" aria-label="${t('period.previous')}">‹</button>
      <div class="picker-wrap">
        <button class="period-label" id="period-btn" aria-haspopup="dialog" aria-expanded="false">${esc(rangeLabel())}<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg></button>
        <div class="picker" id="picker" role="dialog" aria-label="${t('period.choose')}" hidden></div>
      </div>
      <button class="btn icon" data-shift="1" aria-label="${t('period.next')}" ${state.offset >= 0 ? 'disabled' : ''}>›</button>`
        : ''
    }
    ${state.unit === 'custom' ? `<input type="date" id="d-from" value="${state.from || ''}" aria-label="${t('period.from')}"><input type="date" id="d-to" value="${state.to || ''}" aria-label="${t('period.to')}">` : ''}
    <div class="seg" role="group" aria-label="${t('period.label')}">${UNITS.map((u) => `<button data-unit="${u}" class="${state.unit === u ? 'on' : ''}" aria-pressed="${state.unit === u}">${t(`unit.${u}`)}</button>`).join('')}</div>
  </div>`;
}
function bindPeriod() {
  app.querySelectorAll('[data-unit]').forEach(
    (b) =>
      (b.onclick = () => {
        state.unit = b.dataset.unit;
        state.offset = 0;
        if (state.unit === 'custom' && !state.from) {
          const d = new Date();
          state.to = isoDay(d);
          d.setDate(d.getDate() - 29);
          state.from = isoDay(d);
        }
        persist();
        render();
      }),
  );
  const pb = $('#period-btn', app);
  if (pb) pb.onclick = () => ($('#picker', app).hidden ? openPicker() : closePicker());
  app.querySelectorAll('[data-shift]').forEach(
    (b) =>
      (b.onclick = () => {
        state.offset = Math.min(0, state.offset + Number(b.dataset.shift));
        render();
      }),
  );
  const f = $('#d-from', app),
    to = $('#d-to', app);
  if (f)
    [f, to].forEach(
      (i) =>
        (i.onchange = () => {
          if (f.value && to.value && f.value <= to.value) {
            state.from = f.value;
            state.to = to.value;
            persist();
            render();
          }
        }),
    );
}

// ---------- period picker (calendar) ----------
const weekStart = (d) => {
  const x = new Date(d);
  x.setHours(0, 0, 0, 0);
  x.setDate(x.getDate() - ((x.getDay() + 6) % 7));
  return x;
};
const picker = { y: 0, m: 0 };
function openPicker() {
  const sel = new Date(range().from);
  picker.y = sel.getFullYear();
  picker.m = sel.getMonth();
  drawPicker();
  $('#picker', app).hidden = false;
  $('#period-btn', app).setAttribute('aria-expanded', 'true');
}
function closePicker() {
  const p = $('#picker', app);
  if (!p || p.hidden) return;
  p.hidden = true;
  $('#period-btn', app).setAttribute('aria-expanded', 'false');
}
function choose(offset) {
  state.offset = Math.min(0, offset);
  closePicker();
  render();
}
function drawPicker() {
  const p = $('#picker', app),
    now = new Date(),
    sel = new Date(range().from);
  const firstYear = new Date(state.bounds?.first || Date.now()).getFullYear();
  const months = Array.from({ length: 12 }, (_, i) =>
    new Date(2000, i, 1).toLocaleDateString(I18N.locale, { month: 'short' }).replace('.', ''),
  );
  const head = (label, canPrev, canNext) => `<div class="pk-head">
    <button class="btn icon" data-pk="-1" ${canPrev ? '' : 'disabled'} aria-label="${t('pk.prev')}">‹</button><b>${label}</b>
    <button class="btn icon" data-pk="1" ${canNext ? '' : 'disabled'} aria-label="${t('pk.next')}">›</button></div>`;
  let html = '';
  if (state.unit === 'month') {
    html =
      head(picker.y, picker.y > firstYear, picker.y < now.getFullYear()) +
      `<div class="pk-grid">${months
        .map((m, i) => {
          const future = picker.y > now.getFullYear() || (picker.y === now.getFullYear() && i > now.getMonth());
          const on = picker.y === sel.getFullYear() && i === sel.getMonth();
          return `<button data-off="${(picker.y - now.getFullYear()) * 12 + i - now.getMonth()}" class="${on ? 'on' : ''}" ${future ? 'disabled' : ''}>${m}</button>`;
        })
        .join('')}</div>`;
  } else if (state.unit === 'year') {
    const years = [];
    for (let y = firstYear; y <= now.getFullYear(); y++) years.push(y);
    html = `<div class="pk-title">${t('period.chooseYear')}</div><div class="pk-grid">${years.map((y) => `<button data-off="${y - now.getFullYear()}" class="${y === sel.getFullYear() ? 'on' : ''}">${y}</button>`).join('')}</div>`;
  } else if (state.unit === 'week') {
    const first = new Date(picker.y, picker.m, 1),
      cur = weekStart(now),
      selW = weekStart(sel).getTime();
    const earliest = new Date(state.bounds?.first || Date.now());
    html =
      head(
        cap(first.toLocaleDateString(I18N.locale, { month: 'long', year: 'numeric' })),
        first > new Date(earliest.getFullYear(), earliest.getMonth(), 1),
        first < new Date(now.getFullYear(), now.getMonth(), 1),
      ) +
      `<div class="pk-weeks"><div class="pk-dow">${t('dow.letters')
        .map((d) => `<span>${d}</span>`)
        .join('')}</div>`;
    for (let w = weekStart(first); w.getMonth() === picker.m || w < first; w.setDate(w.getDate() + 7)) {
      const off = Math.round((w - cur) / (7 * DAY));
      html += `<button class="pk-week ${w.getTime() === selW ? 'on' : ''}" data-off="${off}" ${off > 0 ? 'disabled' : ''}>${[
        0, 1, 2, 3, 4, 5, 6,
      ]
        .map((i) => {
          const d = new Date(w);
          d.setDate(d.getDate() + i);
          return `<span class="${d.getMonth() !== picker.m ? 'out' : ''} ${d.toDateString() === now.toDateString() ? 'today' : ''}">${d.getDate()}</span>`;
        })
        .join('')}</button>`;
    }
    html += '</div>';
  }
  p.innerHTML = html;
  p.querySelectorAll('[data-off]').forEach((b) => (b.onclick = () => choose(Number(b.dataset.off))));
  p.querySelectorAll('[data-pk]').forEach(
    (b) =>
      (b.onclick = (e) => {
        e.stopPropagation();
        const d = Number(b.dataset.pk);
        if (state.unit === 'month') picker.y += d;
        else {
          picker.m += d;
          if (picker.m < 0) {
            picker.m = 11;
            picker.y--;
          }
          if (picker.m > 11) {
            picker.m = 0;
            picker.y++;
          }
        }
        drawPicker();
      }),
  );
}
document.addEventListener('click', (e) => {
  if (!e.target.closest('.picker-wrap')) closePicker();
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') closePicker();
});
const persist = () => localStorage.setItem('sonar-period', JSON.stringify({ unit: state.unit, from: state.from, to: state.to }));

// ---------- shared pieces ----------
const titlebar = (title, sub, right = '') =>
  `<div class="titlebar"><div><h1>${esc(title)}</h1>${sub ? `<p>${sub}</p>` : ''}</div>${right}</div>`;

// At most three names, so a line never grows too long: "A, B, C +2"
const shortList = (names) => names.slice(0, 3).join(', ') + (names.length > 3 ? ` +${names.length - 3}` : '');

function rankList(items, kind, { limit = 5, big = false, by = state.by, sub = null } = {}) {
  if (!items.length) return `<p class="empty">${t('empty.period')}</p>`;
  const max = Math.max(...items.map((i) => (by === 'plays' ? i.plays : i.ms)));
  return `<ol class="rank${big ? ' big' : ''}">${items
    .slice(0, limit)
    .map((it, i) => {
      const href =
        kind === 'artist'
          ? artistHref(it.name)
          : kind === 'track'
            ? trackHref(it.name, it.artist)
            : kind === 'album'
              ? artistHref(it.artists[0])
              : null;
      const name = kind === 'genre' ? genreName(it.name) : kind === 'track' ? songName(it.name) : it.name;
      const who = kind === 'artist' ? (it.genres || []).slice(0, 2).map(genreName) : it.artists || [it.artist];
      // Same order in every ranking: plays · distinct songs · who. The short lists only have room for part of it.
      const line = [
        t('plays', { n: it.plays }),
        kind === 'track' ? '' : t('distinctShort', { n: it.tracks }),
        kind === 'artist' && !big ? '' : shortList(who),
      ];
      const subtitle = sub ? sub(it) : big || kind === 'artist' ? esc(line.filter(Boolean).join(' · ')) : esc(shortList(who));
      const main = by === 'plays' ? t('plays', { n: it.plays }) : dur(it.ms);
      // the plays are already under the name
      const second = by === 'plays' ? dur(it.ms) : '';
      const val = by === 'plays' ? it.plays : it.ms;
      return `<li><${href ? `a href="${href}"` : 'div'} class="row">
      <span class="n">${i + 1}</span>${kind === 'genre' ? genreArt(it.name) : cover(it.image, name, kind === 'artist')}
      <span class="t"><b>${esc(name)}</b><span${sub ? '' : ` title="${esc(who.join(', '))}"`}>${subtitle}</span></span>
      <span class="v"><b>${main}</b>${big ? second : ''}</span></${href ? 'a' : 'div'}>
      ${big ? `<span class="bar"><i style="width:${(val / max) * 100}%"></i></span>` : ''}</li>`;
    })
    .join('')}</ol>`;
}

function shareRows(rows) {
  const total = rows.reduce((s, r) => s + r.ms, 0) || 1;
  return `<div class="share">${rows.map((r) => `<div class="row"><span title="${esc(r.name)}">${esc(r.name)}</span><span class="track"><i style="width:${(r.ms / rows[0].ms) * 100}%"></i></span><span class="pct">${pct(r.share ?? r.ms / total)}</span></div>`).join('')}</div>`;
}
// "uk garage" → "UK garage", "k-pop" → "K-pop", "alternative r&b" → "Alternative R&B"
const genreName = (g) => cap(g.replace(/\b(uk|us|edm|idm|r&b|dj|ebm)\b/g, (m) => m.toUpperCase()));
const deviceName = (code) => (t(`dev.${code}`) === `dev.${code}` ? code : t(`dev.${code}`));

function heatmapHTML(grid) {
  const max = Math.max(1, ...grid.flat());
  const days = t('dow.short'),
    full = t('dow.long');
  let h = `<div class="heat" role="img" aria-label="${t('heat.aria')}"><span></span>`;
  for (let i = 0; i < 24; i++) h += `<span class="hl">${i % 3 === 0 ? i : ''}</span>`;
  grid.forEach((row, d) => {
    h += `<span>${days[d]}</span>`;
    row.forEach((v, i) => {
      const o = v ? 0.12 + 0.88 * (v / max) : 0;
      h += `<span class="c" style="${v ? `background:color-mix(in srgb, var(--accent) ${Math.round(o * 100)}%, var(--raised))` : ''}" data-tip="${esc(t('heat.tip', { day: full[d], h: i, d: dur(v) }))}"></span>`;
    });
  });
  return `${h}</div>`;
}

// The year of the chosen period; the days outside the period are dimmed, so it is clear what the rest of the page measures.
// `scale`: the days the colours are measured against, so several years side by side use the same shades.
const CAL_SHADES = ['var(--raised)', ...[22, 42, 62, 82, 100].map((p) => `color-mix(in srgb, var(--accent) ${p}%, var(--raised))`)];
const calLegend = () =>
  `<div class="legend" style="margin-top:10px">${t('cal.less')} ${CAL_SHADES.map((s) => `<i style="background:${s}"></i>`).join('')} ${t('cal.more')}</div>`;
// Several years laid over one: each date adds up that date in every year of the period. They are drawn on the grid of a
// leap year, so 29 February has its own day.
const leapYear = (y) => {
  while (new Date(y, 1, 29).getMonth() !== 1) y--;
  return y;
};
function mergeYears(days, year) {
  const byDay = new Map();
  for (const d of days) {
    const k = d.d.slice(5);
    const v = byDay.get(k) || { ms: 0, plays: 0 };
    byDay.set(k, { ms: v.ms + d.ms, plays: v.plays + d.plays });
  }
  return [...byDay].map(([k, v]) => ({ d: `${year}-${k}`, ...v }));
}

function calendarSVG(days, year, from = -Infinity, to = Infinity, scale = days, merged = false) {
  const map = new Map(days.map((d) => [d.d, d]));
  const vals = scale.map((d) => d.ms).sort((a, b) => a - b);
  const q = [0.25, 0.5, 0.75, 0.9].map((p) => vals[Math.floor(p * (vals.length - 1))] || 0);
  const level = (v) => (!v ? 0 : 1 + q.filter((x) => v > x).length);
  const shades = CAL_SHADES;
  const S = 14,
    G = 3,
    start = new Date(year, 0, 1),
    off = (start.getDay() + 6) % 7;
  let cells = '',
    months = '';
  for (let d = new Date(start), i = 0; d.getFullYear() === year; d.setDate(d.getDate() + 1), i++) {
    const idx = i + off,
      x = 30 + Math.floor(idx / 7) * (S + G),
      y = 18 + (idx % 7) * (S + G);
    const iso = `${year}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const r = map.get(iso);
    const out = d.getTime() < from || d.getTime() >= to ? ' opacity="0.3"' : '';
    cells += `<rect x="${x}" y="${y}" width="${S}" height="${S}" rx="3" fill="${shades[level(r?.ms)]}"${out} data-tip="${
      merged
        ? `${esc(fmtDate(`${iso}T12:00:00`, { day: 'numeric', month: 'long' }))} · ${r ? t('cal.total', { d: dur(r.ms), p: t('plays', { n: r.plays }) }) : t('cal.none')}`
        : `${esc(fmtDay(iso))} · ${r ? `${dur(r.ms)}, ${t('plays', { n: r.plays })}` : t('cal.none')}`
    }"/>`;
    if (d.getDate() === 1)
      months += `<text x="${x}" y="11" fill="var(--faint)" font-size="11">${d.toLocaleDateString(I18N.locale, { month: 'short' })}</text>`;
  }
  const lab = t('cal.rows')
    .map((l, i) => `<text x="0" y="${18 + i * (S + G) + 11}" fill="var(--faint)" font-size="11">${l}</text>`)
    .join('');
  const w = 30 + 54 * (S + G);
  return `<svg viewBox="0 0 ${w} ${18 + 7 * (S + G)}" width="100%" style="max-width:${w}px;display:block" role="img" aria-label="${t('cal.aria', { y: year })}">${months}${lab}${cells}</svg>`;
}

const hFmt = (v) => `${new Intl.NumberFormat(I18N.locale, { maximumFractionDigits: 1, minimumFractionDigits: 1 }).format(v)} h`;
function mountChart(sel, pts, unit) {
  const el = $(sel, app);
  if (!el || !pts.length) return;
  const labels = pts.map((p) => (unit === 'month' ? fmtMonth(p.k) : fmtDate(`${p.k}T12:00:00`, { day: 'numeric', month: 'short' })));
  const values = pts.map((p) => +hours(p.ms).toFixed(2));
  if (pts.length <= 40)
    Charts.bars(el, { labels, values, format: hFmt, tickFormat: (v) => `${v} h`, highlight: values.indexOf(Math.max(...values)) });
  else Charts.line(el, { labels, values, name: t('chart.hours'), format: hFmt, tickFormat: (v) => `${v} h` });
}
// Hours of the day. Short times are shown in minutes.
const hourBars = (el, arr) => {
  const inMinutes = Math.max(...arr) < 2 * 3600000;
  const format = inMinutes ? (v) => `${num(v)} min` : hFmt;
  const toValue = inMinutes ? (v) => Math.round(v / 60000) : (v) => +hours(v).toFixed(2);
  Charts.bars(el, {
    labels: arr.map((_, i) => `${i}:00`),
    values: arr.map(toValue),
    format,
    tickFormat: (v) => `${num(v)} ${inMinutes ? 'min' : 'h'}`,
    highlight: arr.indexOf(Math.max(...arr)),
    xAt: [0, 6, 12, 18, 23],
  });
};
// Big figures get smaller until they fit in their box.
function fitFigures() {
  for (const el of app.querySelectorAll('.kpi .value')) {
    el.style.fontSize = '';
    const over = el.scrollWidth / el.clientWidth;
    if (over > 1) el.style.fontSize = `${Math.max(13, Math.floor((parseFloat(getComputedStyle(el).fontSize) / over) * 0.98))}px`;
  }
}
window.addEventListener('resize', fitFigures);

function skeleton() {
  app.innerHTML = `<div class="skeleton" aria-label="${t('loading')}"></div>`;
}
function failed(e) {
  app.innerHTML = `${titlebar(t('error.title'))}<div class="panel"><p>${esc(e.message)}</p><p class="note">${t('error.hint')}</p></div>`;
}

// ---------- views ----------
// What a section asks for to draw itself. If the user has gone somewhere else by the time it arrives, it is dropped:
// otherwise a slow section would be drawn over the one that is open.
let turn = 0;
const STALE = Symbol('stale');
function pageApi(path) {
  const mine = turn;
  const check = (pass) => (x) => {
    if (mine !== turn) throw STALE;
    return pass(x);
  };
  return api(path).then(
    check((x) => x),
    check((e) => Promise.reject(e)),
  );
}
// Asks only for the statistics a section shows.
const stats = (r, only, by = 'ms') => pageApi(`/api/overview?from=${r.from}&to=${r.to}&by=${by}&only=${only}`);

async function viewOverview() {
  const r = range();
  const [o, latest] = await Promise.all([
    stats(r, 'totals,previous,series,peaks,sessions,newArtists,streaks,topArtists,topTracks,topAlbums,topGenres,heatmap,habits'),
    pageApi('/api/recent?limit=10'),
  ]);
  const tt = o.totals,
    p = o.previous,
    cmp = state.unit !== 'all';
  const spanDays = Math.max(1, Math.round((r.to - r.from) / DAY));
  const unit = o.series.unit;
  const pk = o.peaks,
    ss = o.sessions.longest;
  app.innerHTML = `<div class="${pageClass}">
    ${titlebar(t('ov.title'), `${esc(rangeLabel())} · ${t('plays', { n: tt.plays })}`, periodControls())}
    <section class="kpis" aria-label="${t('ov.title')}">
      <div class="kpi"><div class="label">${t('kpi.time')}</div><div class="value hero">${dur(tt.ms, true)}</div><div class="delta">${cmp ? delta(tt.ms, p.ms, prevLabel()) : t('kpi.perDay', { d: dur(tt.ms / spanDays) })}</div></div>
      <div class="kpi"><div class="label">${t('kpi.plays')}</div><div class="value">${num(tt.plays)}</div><div class="delta">${cmp ? delta(tt.plays, p.plays, prevLabel()) : t('kpi.min30')}</div></div>
      <div class="kpi"><div class="label">${t('kpi.tracks')}</div><div class="value">${num(tt.tracks)}</div><div class="delta">${cmp ? delta(tt.tracks, p.tracks, prevLabel()) : ''}</div></div>
      <div class="kpi"><div class="label">${t('kpi.artists')}</div><div class="value">${num(tt.artists)}</div><div class="delta">${t('kpi.newInPeriod', { x: t('newN', { n: o.newArtists.count }) })}</div></div>
      <div class="kpi"><div class="label">${t('kpi.days')}</div><div class="value">${num(tt.days)}</div><div class="delta">${t('kpi.ofDays', { d: t('days', { n: spanDays }) })}</div></div>
      <div class="kpi"><div class="label">${t('kpi.streak')}</div><div class="value">${t('days', { n: o.streaks.current.len })}</div><div class="delta">${t('kpi.record', { d: t('days', { n: o.streaks.best.len || 0 }) })}</div></div>
    </section>
    <div class="grid">
      <section class="panel s8"><header><h2>${t(`ov.hoursPer.${unit}`)}</h2><small>${t(`ov.highlight.${unit}`)}</small></header><div id="ch-series"></div></section>
      <section class="panel s4"><header><h2>${t('ov.topArtists')}</h2><a href="#/top" data-tab="artists">${t('ov.see50')}</a></header>${rankList(o.topArtists, 'artist')}</section>
      <section class="panel s4"><header><h2>${t('ov.topTracks')}</h2><a href="#/top" data-tab="tracks">${t('ov.see50')}</a></header>${rankList(o.topTracks, 'track')}</section>
      <section class="panel s4"><header><h2>${t('ov.topAlbums')}</h2><a href="#/top" data-tab="albums">${t('ov.see50')}</a></header>${rankList(o.topAlbums, 'album')}</section>
      <section class="panel s4"><header><h2>${t('ov.topGenres')}</h2><a href="#/top" data-tab="genres">${t('ov.see50')}</a></header>${!o.topGenres.length && tt.plays ? `<p class="empty">${t('top.noGenres')}</p>` : rankList(o.topGenres, 'genre')}</section>
      <section class="panel s12"><header><h2>${t('ov.highlights')}</h2></header><div class="facts four">
        <div class="fact"><div class="label">${t('ov.bestDay')}</div><div class="value">${pk.day ? dur(pk.day.ms) : '—'}</div><div class="sub">${pk.day ? esc(fmtDay(pk.day.d)) : ''}</div></div>
        <div class="fact"><div class="label">${t('ov.favHour')}</div><div class="value">${pk.hour ? `${pk.hour.h}:00 – ${pk.hour.h + 1}:00` : '—'}</div><div class="sub">${pk.hour ? t('ov.inThatHour', { d: dur(pk.hour.ms) }) : ''}</div></div>
        <div class="fact"><div class="label">${t('ov.loop')}</div><div class="value">${pk.loop ? `<a href="${trackHref(pk.loop.track, pk.loop.artist)}">${esc(songName(pk.loop.track))}</a>` : '—'}</div><div class="sub">${pk.loop ? t('ov.loopSub', { n: pk.loop.n, date: esc(fmtDate(`${pk.loop.d}T12:00:00`, { day: 'numeric', month: 'long' })) }) : ''}</div></div>
        <div class="fact"><div class="label">${t('ov.longest')}</div><div class="value">${ss ? dur(ss.ms) : '—'}</div><div class="sub">${ss ? t('ov.longestSub', { songs: t('songs', { n: ss.tracks }), date: esc(fmtDate(ss.start, { day: 'numeric', month: 'short' })) }) : ''}</div></div>
      </div></section>
      <section class="panel s7"><header><h2>${t('ov.when')}</h2><small>${t('ov.whenSub')}</small></header>${heatmapHTML(o.heatmap)}</section>
      <section class="panel s5"><header><h2>${t('ov.devices')}</h2><small>${t('ov.devicesSub')}</small></header>${o.habits.platforms.length ? shareRows(o.habits.platforms.map((x) => ({ ...x, name: deviceName(x.name) }))) : `<p class="empty">${t('ov.noDevices')}</p>`}</section>
      <section class="panel s12"><header><h2>${t('rec.title')}</h2><a href="#/history">${t('rec.seeAll')}</a></header>${latest.length ? `<ol class="plays">${latest.map(playRow).join('')}</ol>` : `<p class="empty">${t('rec.empty')}</p>`}</section>
    </div></div>`;
  bindPeriod();
  app.querySelectorAll('[data-tab]').forEach(
    (a) =>
      (a.onclick = () => {
        state.tab = a.dataset.tab;
      }),
  );
  mountChart('#ch-series', o.series.points, unit);
}

async function viewTop() {
  const r = range();
  const tabs = ['artists', 'tracks', 'albums', 'genres'];
  if (!tabs.includes(state.tab)) state.tab = 'artists';
  const part = { artists: 'topArtists', tracks: 'topTracks', albums: 'topAlbums', genres: 'topGenres,totals' }[state.tab];
  const o = await stats(r, part, state.by);
  const [items, kind] = {
    artists: [o.topArtists, 'artist'],
    tracks: [o.topTracks, 'track'],
    albums: [o.topAlbums, 'album'],
    genres: [o.topGenres, 'genre'],
  }[state.tab];
  const list =
    kind === 'genre' && !items.length && o.totals.plays
      ? `<p class="empty">${t('top.noGenres')}</p>`
      : `${rankList(items, kind, { limit: 50, big: true })}${kind === 'genre' && items.length ? `<p class="note" style="margin:14px 0 0">${t('top.genresNote')}</p>` : ''}`;
  app.innerHTML = `<div class="${pageClass}">
    ${titlebar(t('top.title'), esc(rangeLabel()), periodControls())}
    <section class="panel">
      <header>
        <div class="seg" role="tablist">${tabs.map((k) => `<button role="tab" data-tabk="${k}" class="${state.tab === k ? 'on' : ''}" aria-selected="${state.tab === k}">${t(`top.${k}`)}</button>`).join('')}</div>
        <div class="seg" role="group" aria-label="${t('top.sortBy')}">
          <button data-by="ms" class="${state.by === 'ms' ? 'on' : ''}">${t('top.byTime')}</button>
          <button data-by="plays" class="${state.by === 'plays' ? 'on' : ''}">${t('top.byPlays')}</button></div>
      </header>${list}
    </section></div>`;
  bindPeriod();
  app.querySelectorAll('[data-tabk]').forEach(
    (b) =>
      (b.onclick = () => {
        state.tab = b.dataset.tabk;
        render();
      }),
  );
  app.querySelectorAll('[data-by]').forEach(
    (b) =>
      (b.onclick = () => {
        state.by = b.dataset.by;
        render();
      }),
  );
}

async function viewHabits() {
  const r = range();
  // one calendar per year of the period, newest first: a month shows its year, "All" shows every year
  const last = new Date(r.to - 1).getFullYear();
  const first = Math.min(last, new Date(Math.max(r.from, state.bounds?.first || r.from)).getFullYear());
  const years = Array.from({ length: last - first + 1 }, (_, i) => last - i);
  const [o, ...cals] = await Promise.all([
    stats(r, 'habits,heatmap,streaks,sessions'),
    ...years.map((y) => pageApi(`/api/calendar?year=${y}`)),
  ]);
  const totals = cals[0].years.filter((y) => years.includes(y.y));
  const allDays = cals.flatMap((c) => c.days);
  const whole = state.unit === 'year' || state.unit === 'all';
  const inRange = (d) => {
    const ts = new Date(`${d.d}T12:00:00`).getTime();
    return ts >= r.from && ts < r.to;
  };
  const calendars =
    years.length > 1
      ? `${calendarSVG(mergeYears(whole ? allDays : allDays.filter(inRange), leapYear(last)), leapYear(last), -Infinity, Infinity, undefined, true)}`
      : whole
        ? calendarSVG(cals[0].days, last)
        : calendarSVG(cals[0].days, last, r.from, r.to);
  const sum = totals.reduce((a, y) => ({ ms: a.ms + y.ms, plays: a.plays + y.plays }), { ms: 0, plays: 0 });
  const h = o.habits,
    byHour = Array(24).fill(0),
    byDow = o.heatmap.map((row) => row.reduce((a, b) => a + b, 0));
  o.heatmap.forEach((row) =>
    row.forEach((v, i) => {
      byHour[i] += v;
    }),
  );
  const st = o.streaks;
  const ymd = (s) => esc(fmtDate(`${s}T12:00:00`));
  app.innerHTML = `<div class="${pageClass}">
    ${titlebar(t('hab.title'), esc(rangeLabel()), periodControls())}
    <div class="grid">
      <section class="panel s12"><header><h2>${t('hab.calendar', { y: years.length > 1 ? `${first} – ${last}` : last })}</h2>
        <small>${sum.plays ? `${dur(sum.ms, true)} · ${t('plays', { n: sum.plays })}` : t('hab.noData')}</small></header>
        <div class="cal">${calendars}${calLegend()}</div></section>
      <section class="panel s7"><header><h2>${t('hab.heatmap')}</h2><small>${esc(rangeLabel())}</small></header>${heatmapHTML(o.heatmap)}</section>
      <section class="panel s5"><header><h2>${t('hab.streaks')}</h2><small>${t('hab.streaksSub')}</small></header><div class="facts">
        <div class="fact"><div class="label">${t('hab.current')}</div><div class="value">${t('days', { n: st.current.len })}</div><div class="sub">${st.current.len ? t('hab.since', { date: ymd(st.current.start) }) : t('hab.startOne')}</div></div>
        <div class="fact"><div class="label">${t('hab.best')}</div><div class="value">${t('days', { n: st.best.len || 0 })}</div><div class="sub">${st.best.start ? `${ymd(st.best.start)} – ${ymd(st.best.end)}` : ''}</div></div>
        <div class="fact"><div class="label">${t('hab.totalDays')}</div><div class="value">${num(st.activeDays)}</div></div>
        <div class="fact"><div class="label">${t('hab.sessions')}</div><div class="value">${num(o.sessions.count)}</div><div class="sub">${t('hab.sessionsSub')}</div></div>
      </div></section>
      <section class="panel s6"><header><h2>${t('hab.byHour')}</h2></header><div id="ch-hour"></div></section>
      <section class="panel s6"><header><h2>${t('hab.byDow')}</h2></header><div id="ch-dow"></div></section>
      <section class="panel s4"><header><h2>${t('hab.how')}</h2></header><div class="facts">
        <div class="fact"><div class="label">${t('hab.skipped')}</div><div class="value">${pct(h.skipRate)}</div><div class="sub">${t('hab.skippedSub')}</div></div>
        <div class="fact"><div class="label">${t('hab.shuffle')}</div><div class="value">${pct(h.shuffleRate)}</div></div>
        <div class="fact"><div class="label">${t('hab.offline')}</div><div class="value">${pct(h.offlineRate, 1)}</div></div>
        <div class="fact"><div class="label">${t('hab.avg')}</div><div class="value">${h.avgMs ? `${Math.floor(h.avgMs / 60000)}:${String(Math.round((h.avgMs % 60000) / 1000)).padStart(2, '0')}` : '—'}</div></div>
      </div><p class="note" style="margin:14px 0 0">${t('hab.exportOnly')}</p></section>
      <section class="panel s4"><header><h2>${t('hab.devices')}</h2></header>${h.platforms.length ? shareRows(h.platforms.map((x) => ({ ...x, name: deviceName(x.name) }))) : `<p class="empty">${t('hab.devicesNone')}</p>`}</section>
      <section class="panel s4"><header><h2>${t('hab.sources')}</h2></header>${h.sources.length ? shareRows(h.sources.map((s) => ({ name: t(`src.${s.name}`), ms: s.n }))) : `<p class="empty">${t('empty.period')}</p>`}</section>
    </div></div>`;
  bindPeriod();
  hourBars($('#ch-hour', app), byHour);
  Charts.bars($('#ch-dow', app), {
    labels: t('dow.short'),
    values: byDow.map((v) => +hours(v).toFixed(2)),
    format: hFmt,
    tickFormat: (v) => `${v} h`,
    highlight: byDow.indexOf(Math.max(...byDow)),
  });
}

async function viewDiscover() {
  const r = range();
  const [o, d] = await Promise.all([stats(r, 'newArtists,obsessions'), pageApi('/api/discovery')]);
  const months = d.perMonth.slice(-24);
  const milestones = [
    ...d.milestones
      .slice(-3)
      .reverse()
      .map(
        (m) =>
          `<div class="fact"><div class="label">${t('dis.playN', { n: num(m.n) })}</div><div class="value">${esc(fmtDate(m.ts))}</div></div>`,
      ),
    ...d.hourMilestones
      .slice(-3)
      .reverse()
      .map(
        (m) =>
          `<div class="fact"><div class="label">${t('dis.hoursN', { n: num(m.h) })}</div><div class="value">${esc(fmtDate(m.ts))}</div></div>`,
      ),
  ].join('');
  app.innerHTML = `<div class="${pageClass}">
    ${titlebar(t('dis.title'), esc(rangeLabel()), periodControls())}
    <div class="grid">
      <section class="panel s8"><header><h2>${t('dis.newPerMonth')}</h2><small>${t('dis.last24')}</small></header><div id="ch-new"></div></section>
      <section class="panel s4"><header><h2>${t('dis.milestones')}</h2><small>${t('dis.allTime')}</small></header><div class="facts">${milestones || `<p class="empty">${t('dis.noMilestones')}</p>`}</div></section>
      <section class="panel s6"><header><h2>${t('dis.newIn', { period: esc(inline(rangeLabel())) })}</h2><small>${t('firstTimeArtists', { n: o.newArtists.count })}</small></header>${rankList(o.newArtists.top, 'artist', { limit: 8, sub: (a) => t('dis.playsShort', { n: num(a.plays) }) })}</section>
      <section class="panel s6"><header><h2>${t('dis.obsessions')}</h2><small>${t('dis.obsessionsSub')}</small></header>
        ${o.obsessions.length ? `<ol class="rank">${o.obsessions.map((x, i) => `<li><a class="row" href="${trackHref(x.track, x.artist)}"><span class="n">${i + 1}</span>${cover(x.image, x.track)}<span class="t"><b>${esc(songName(x.track))}</b><span>${esc(x.artist)}</span></span><span class="v"><b>${t('days', { n: x.len })}</b>${esc(fmtDate(`${x.start}T12:00:00`, { day: 'numeric', month: 'short' }))}</span></a></li>`).join('')}</ol>` : `<p class="empty">${t('dis.noObsessions')}</p>`}</section>
      <section class="panel s6"><header><h2>${t('dis.forgotten')}</h2><small>${t('dis.forgottenSub')}</small></header>
        ${
          d.forgotten.length
            ? `<ol class="rank">${d.forgotten
                .slice(0, 8)
                .map(
                  (x, i) =>
                    `<li><a class="row" href="${trackHref(x.name, x.artist)}"><span class="n">${i + 1}</span>${cover(x.image, x.name)}<span class="t"><b>${esc(songName(x.name))}</b><span>${esc(x.artist)}</span></span><span class="v"><b>${t('times', { n: x.plays })}</b>${t('dis.lastPlayed', { date: esc(fmtDate(x.last, { month: 'short', year: 'numeric' })) })}</span></a></li>`,
                )
                .join('')}</ol>`
            : `<p class="empty">${t('dis.noForgotten')}</p>`
        }</section>
      <section class="panel s6"><header><h2>${t('dis.latest')}</h2><small>${t('dis.latestSub')}</small></header>
        ${
          d.latest.length
            ? `<ol class="rank">${d.latest
                .slice(0, 8)
                .map(
                  (x, i) =>
                    `<li><a class="row" href="${artistHref(x.name)}"><span class="n">${i + 1}</span>${cover(x.image, x.name, true)}<span class="t"><b>${esc(x.name)}</b><span>${t('dis.sinceDate', { date: esc(fmtDate(x.first)) })}</span></span><span class="v"><b>${dur(x.ms)}</b>${t('dis.inTotal')}</span></a></li>`,
                )
                .join('')}</ol>`
            : `<p class="empty">${t('empty.period')}</p>`
        }</section>
    </div></div>`;
  bindPeriod();
  if (months.length)
    Charts.bars($('#ch-new', app), {
      labels: months.map((m) => fmtMonth(m.k)),
      values: months.map((m) => m.n),
      format: (v) => num(v),
      highlight: months.length - 1,
    });
}

// The genres of an artist and, with the pencil, a small editor: what the user writes is never replaced.
function genreChips(a) {
  const box = $('#genres', app);
  const draw = () => {
    box.className = 'chips';
    box.innerHTML = `${a.genres
      .slice(0, 5)
      .map((g) => `<span class="chip">${esc(genreName(g))}</span>`)
      .join('')}<button class="chip edit" type="button">${t(a.genres.length ? 'gen.edit' : 'gen.add')}</button>`;
    $('button', box).onclick = open;
  };
  async function save(genres) {
    try {
      const r = await api('/api/genres', { method: 'POST', body: JSON.stringify({ name: a.name, genres }) });
      if (r.genres) a.genres = r.genres;
      a.genresManual = !!r.genres;
      toast(t(r.genres ? 'gen.saved' : 'gen.auto'));
      draw();
    } catch (e) {
      toast(e.message);
    }
  }
  async function open() {
    let list = a.genres.slice(0, 5);
    const known = await api('/api/genres').catch(() => []);
    box.className = 'genre-edit';
    box.innerHTML = `<div class="chips"></div><form><input type="text" list="genre-list" maxlength="40" autocomplete="off" placeholder="${t('gen.write')}" aria-label="${t('gen.write')}">
      <datalist id="genre-list">${known.map((g) => `<option value="${esc(g)}">`).join('')}</datalist>
      <button class="btn" type="submit">${t('gen.put')}</button></form>
      <div class="row"><button class="btn primary" data-do="save">${t('gen.save')}</button><button class="btn" data-do="cancel">${t('gen.cancel')}</button>${a.genresManual ? `<button class="btn" data-do="auto">${t('gen.backAuto')}</button>` : ''}</div>`;
    const input = $('input', box);
    const chips = () => {
      $('.chips', box).innerHTML = list
        .map(
          (g, i) =>
            `<button class="chip" type="button" data-i="${i}" aria-label="${esc(t('gen.remove', { g: genreName(g) }))}">${esc(genreName(g))}<span aria-hidden="true">×</span></button>`,
        )
        .join('');
      input.disabled = list.length >= 5;
    };
    const put = () => {
      const g = input.value.trim().toLowerCase();
      if (g && !list.includes(g) && list.length < 5) list.push(g);
      input.value = '';
      chips();
    };
    chips();
    input.focus();
    $('form', box).onsubmit = (e) => {
      e.preventDefault();
      put();
    };
    $('.chips', box).onclick = (e) => {
      const b = e.target.closest('[data-i]');
      if (!b) return;
      list = list.filter((_, i) => i !== Number(b.dataset.i));
      chips();
      input.focus();
    };
    box.onkeydown = (e) => e.key === 'Escape' && draw();
    $('[data-do="save"]', box).onclick = () => {
      put(); // what was being written counts too
      save(list);
    };
    $('[data-do="cancel"]', box).onclick = draw;
    const auto = $('[data-do="auto"]', box);
    if (auto) auto.onclick = () => save(null);
  }
  draw();
}

async function viewArtist(name) {
  const a = await pageApi(`/api/artist?name=${encodeURIComponent(name)}`);
  const lastDays = Math.round((Date.now() - a.last) / DAY);
  app.innerHTML = `<div class="${pageClass}">
    <div class="hero-card">${cover(a.image, a.name, true)}<div>
      <div class="crumb"><a href="#/top" data-tab="artists">${t('art.crumb')}</a></div>
      <h1>${esc(a.name)}</h1>
      <p>${t('art.rank', { rank: num(a.rank), of: num(a.of) })}</p>
      <div class="chips" id="genres"></div>
    </div></div>
    <section class="kpis">
      <div class="kpi"><div class="label">${t('kpi.time')}</div><div class="value hero">${dur(a.ms, true)}</div><div class="delta">${exact(a.ms)}</div></div>
      <div class="kpi"><div class="label">${t('kpi.plays')}</div><div class="value">${num(a.plays)}</div></div>
      <div class="kpi"><div class="label">${t('kpi.tracks')}</div><div class="value">${num(a.tracks)}</div></div>
      <div class="kpi"><div class="label">${t('art.daysListening')}</div><div class="value">${num(a.days)}</div></div>
      <div class="kpi"><div class="label">${t('art.first')}</div><div class="value small">${esc(fmtDate(a.first))}</div></div>
      <div class="kpi"><div class="label">${t('art.last')}</div><div class="value small">${esc(fmtDate(a.last))}</div><div class="delta">${lastDays <= 0 ? t('art.today') : t('art.ago', { d: t('days', { n: lastDays }) })}</div></div>
    </section>
    <div class="grid">
      <section class="panel s8"><header><h2>${t('art.hoursPerMonth')}</h2><small>${t('art.sinceFirst')}</small></header><div id="ch-m"></div></section>
      <section class="panel s4"><header><h2>${t('art.whatHour')}</h2></header><div id="ch-h"></div></section>
      <section class="panel s7"><header><h2>${t('art.topTracks')}</h2></header>${rankList(a.topTracks, 'track', { limit: 15, by: 'ms' })}</section>
      <section class="panel s5"><header><h2>${t('art.albums')}</h2></header>${a.albums.length ? shareRows(a.albums) : `<p class="empty">${t('art.noAlbums')}</p>`}</section>
    </div></div>`;
  app.querySelectorAll('[data-tab]').forEach(
    (x) =>
      (x.onclick = () => {
        state.tab = x.dataset.tab;
      }),
  );
  mountChart('#ch-m', a.monthly, 'month');
  hourBars($('#ch-h', app), a.hours);
  genreChips(a);
}

async function viewTrack(artist, name) {
  const tr = await pageApi(`/api/track?name=${encodeURIComponent(name)}&artist=${encodeURIComponent(artist)}`);
  app.innerHTML = `<div class="${pageClass}">
    <div class="hero-card">${cover(tr.image, tr.name)}<div>
      <div class="crumb"><a href="${artistHref(tr.artist)}">${esc(tr.artist)}</a>${tr.album ? ` · ${esc(tr.album)}` : ''}</div>
      <h1>${esc(tr.name)}</h1>
      <p>${t('trk.rank', { rank: num(tr.rank), of: num(tr.of) })}</p>
      ${tr.uri ? `<div class="chips"><a class="chip" href="https://open.spotify.com/track/${esc(tr.uri.split(':').pop())}">${t('trk.open')}</a></div>` : ''}
    </div></div>
    <section class="kpis">
      <div class="kpi"><div class="label">${t('kpi.plays')}</div><div class="value hero">${num(tr.plays)}</div></div>
      <div class="kpi"><div class="label">${t('kpi.time')}</div><div class="value">${dur(tr.ms, true)}</div><div class="delta">${exact(tr.ms)}</div></div>
      <div class="kpi"><div class="label">${t('trk.daysListening')}</div><div class="value">${num(tr.days)}</div></div>
      <div class="kpi"><div class="label">${t('trk.record')}</div><div class="value">${tr.maxDay ? t('times', { n: tr.maxDay.n }) : '—'}</div><div class="delta">${tr.maxDay ? esc(fmtDate(`${tr.maxDay.d}T12:00:00`)) : ''}</div></div>
      <div class="kpi"><div class="label">${t('trk.skip')}</div><div class="value">${pct(tr.skipRate)}</div><div class="delta">${t('trk.skipSub')}</div></div>
      <div class="kpi"><div class="label">${t('art.first')}</div><div class="value small">${esc(fmtDate(tr.first))}</div><div class="delta">${t('trk.firstSub', { date: esc(fmtDate(tr.last)) })}</div></div>
    </section>
    <div class="grid">
      <section class="panel s8"><header><h2>${t('trk.perMonth')}</h2></header><div id="ch-m"></div></section>
      <section class="panel s4"><header><h2>${t('trk.whatHour')}</h2></header><div id="ch-h"></div></section>
    </div></div>`;
  const m = tr.monthly;
  Charts.line($('#ch-m', app), {
    labels: m.map((x) => fmtMonth(x.k)),
    values: m.map((x) => x.plays),
    name: t('kpi.plays'),
    format: (v) => num(v),
  });
  hourBars($('#ch-h', app), tr.hours);
}

function logDetail(l) {
  const [code, ...rest] = String(l.message || '').split(':');
  const v = rest.join(':');
  if (code === 'read') return t('log.read', { n: num(Number(v)) });
  if (code === 'idle') return t('log.idle', { n: num(Number(v)) });
  if (code === 'pc-restart') return t('log.pcRestart', { code: esc(v) });
  if (code === 'import') return t('log.import', { name: esc(v) });
  return esc(l.message);
}

async function viewSettings() {
  const [s, cfg, info] = await Promise.all([pageApi('/api/status'), pageApi('/api/settings'), window.sonar?.appInfo?.() ?? null]);
  state.settings = cfg;
  const nudgeMsg = !s.nudgeConfigured
    ? t('set.nudgeOff')
    : s.nudgeError === 'session-expired'
      ? `<span class="bad">${t('set.nudgeExpired')}</span>`
      : s.nudgeError
        ? `<span class="bad">${t('set.nudgeHttp', { code: esc(s.nudgeError.replace('http:', '')) })}</span>`
        : s.nudgeOk
          ? t('set.nudgeOk', { time: esc(fmtTime(s.nudgeOk)) })
          : t('set.nudgeSoon');
  app.innerHTML = `<div class="${pageClass}">
    ${titlebar(t('set.title'), `${t('set.saved', { plays: t('plays', { n: s.bounds.n }) })}${s.bounds.first ? t('set.since', { date: esc(fmtDate(s.bounds.first)) }) : ''}`)}
    <div class="grid">
      <section class="panel s7"><header><h2>${t('set.import')}</h2></header>
        <label class="drop" id="drop"><input type="file" id="file" accept=".json" multiple hidden>
          ${t('set.drop')}<br><span class="note">${t('set.dropHint')}</span>
        </label>
        <div id="import-out">${importHTML()}</div>
      </section>
      <section class="panel s5"><header><h2>${t('set.live')}</h2></header>
        <div class="conn"><div><b><span class="dot ${s.pcActive ? 'ok' : ''}"></span>${t('set.pc')}</b>
          <p>${!s.pcActive ? t('set.pcOff') : s.nowPlaying ? `${s.nowPlaying.playing ? t('set.playing') : t('set.paused')}: ${esc(songName(s.nowPlaying.title))} · ${esc(s.nowPlaying.artist)}` : t('set.pcIdle')}<br>
          <span class="note">${t('set.pcNote')}</span></p></div></div>
        <div class="conn"><div><b><span class="dot ${s.listenbrainzUser ? 'ok' : ''}"></span>${t('set.lb')}</b>
          <p>${s.listenbrainzUser ? t('set.lbOn', { user: esc(s.listenbrainzUser) }) : t('set.lbOff')}</p></div>
          ${s.listenbrainzUser ? `<button class="btn" id="sync">${t('set.sync')}</button>` : ''}</div>
        <div class="conn"><div><b><span class="dot ${s.nudgeConfigured && !s.nudgeError ? 'ok' : ''}"></span>${t('set.nudge')}</b><p>${nudgeMsg}</p></div></div>
        <div class="conn"><div><b>${t('set.lastCheck')}</b><p>${s.lastSync ? `${esc(fmtDateTime(s.lastSync))} · ${s.lastAdded ? t('newListens', { n: s.lastAdded }) : t('set.noNew')}` : t('set.never')}</p></div></div>
        <div class="conn"><div><b>${t('set.lastListen')}</b><p>${s.lastListen ? `${esc(s.lastListen.track)} · ${esc(s.lastListen.artist)}<br><span class="note">${esc(fmtDateTime(s.lastListen.ts))}</span>` : t('set.none')}</p></div></div>
      </section>
      <section class="panel s7"><header><h2>${t('set.connections')}</h2></header>
        <form class="form" id="conn-form" autocomplete="off">
          <label><span>${t('set.lbUser')}</span><input name="listenbrainzUser" value="${esc(cfg.listenbrainzUser)}" spellcheck="false"></label>
          <label><span>${t('set.lfmUser')}</span><input name="lastfmUser" value="${esc(cfg.lastfmUser)}" spellcheck="false"></label>
          <label class="wide"><span>${t('set.cookie')}</span><input name="listenbrainzCookie" type="password" placeholder="${cfg.hasListenbrainzCookie ? '••••••••••••' : ''}" spellcheck="false">
            <small class="note">${cfg.hasListenbrainzCookie ? `${t('set.cookieSaved')} ` : ''}${t('set.cookieHint')}</small></label>
          <div class="wide"><button class="btn primary" type="submit">${t('set.save')}</button></div>
        </form>
      </section>
      <section class="panel s5"><header><h2>${t('set.app')}</h2></header>
        <div class="conn"><div><b>${t('set.language')}</b></div>
          <div class="seg" role="group" aria-label="${t('set.language')}">${['en', 'es'].map((l) => `<button data-lang="${l}" class="${I18N.lang === l ? 'on' : ''}">${t(`lang.${l}`)}</button>`).join('')}</div></div>
        <div class="conn"><div><b>${t('set.launch')}</b><p>${t('set.launchHint')}</p></div>
          <label class="switch"><input type="checkbox" id="launch" ${cfg.launchAtLogin === '1' ? 'checked' : ''}><span></span></label></div>
        <div class="conn"><div><b>${t('set.backup')}</b><p>${t('set.backupHint')}</p></div><button class="btn" id="backup">${t('set.backupBtn')}</button></div>
        <div class="conn"><div><b>${t('set.where')}</b><p>${t('set.whereHint')}</p></div><button class="btn" id="folder">${t('set.openFolder')}</button></div>
        ${info ? `<p class="note" style="margin:10px 0 0">Sonar ${esc(info.version)}</p>` : ''}
      </section>
      <section class="panel s7"><header><h2>${t('set.log')}</h2></header>
        ${
          s.log.length
            ? `<table class="log"><thead><tr><th>${t('set.when')}</th><th>${t('set.source')}</th><th class="num">${t('set.added')}</th><th>${t('set.detail')}</th></tr></thead><tbody>
        ${s.log.map((l) => `<tr><td>${esc(fmtDateTime(l.at, { dateStyle: 'short', timeStyle: 'short' }))}</td><td>${esc(l.source)}</td><td class="num">${num(l.added)}</td><td>${logDetail(l)}</td></tr>`).join('')}</tbody></table>`
            : `<p class="empty">${t('set.noLog')}</p>`
        }
      </section>
      <section class="panel s5"><header><h2>${t('set.setup')}</h2></header><ol class="steps">
        <li>${t('set.step1')}</li><li>${t('set.step2')}</li><li>${t('set.step3')}</li>
      </ol></section>
    </div></div>`;

  const sb = $('#sync');
  if (sb)
    sb.onclick = async () => {
      sb.disabled = true;
      sb.textContent = t('set.syncing');
      const r = await api('/api/sync', { method: 'POST' }).catch((e) => ({ error: e.message }));
      toast(r.error ? r.error : r.busy ? t('set.busy') : t('newListens', { n: r.added || 0 }));
      render();
      refreshSidebar();
    };
  $('#conn-form').onsubmit = async (e) => {
    e.preventDefault();
    const f = new FormData(e.target),
      patch = { listenbrainzUser: f.get('listenbrainzUser'), lastfmUser: f.get('lastfmUser') };
    if (f.get('listenbrainzCookie')) patch.listenbrainzCookie = f.get('listenbrainzCookie');
    try {
      await api('/api/settings', { method: 'POST', body: JSON.stringify(patch) });
    } catch (err) {
      return toast(err.message); // the form stays as it was
    }
    toast(t('set.savedOk'));
    render();
    refreshSidebar();
  };
  app.querySelectorAll('[data-lang]').forEach(
    (b) =>
      (b.onclick = async () => {
        await api('/api/settings', { method: 'POST', body: JSON.stringify({ language: b.dataset.lang }) });
        I18N.set(b.dataset.lang);
        translateShell();
        render();
        refreshSidebar();
      }),
  );
  $('#launch').onchange = (e) => window.sonar?.setLaunchAtLogin(e.target.checked);
  $('#backup').onclick = async () => {
    const r = await window.sonar?.backup();
    if (r?.saved) toast(t('set.backupDone'));
    else if (r?.error) toast(r.error);
  };
  $('#folder').onclick = () => window.sonar?.openDataFolder();

  const drop = $('#drop'),
    input = $('#file');
  const handle = async (files) => {
    if (state.imp?.busy) return;
    const list = [...files];
    state.imp = { results: [], busy: null };
    drop.classList.add('busy');
    for (const [i, f] of list.entries()) {
      state.imp.busy = { i: i + 1, n: list.length, name: f.name };
      paintImport();
      try {
        if (!/\.json$/i.test(f.name)) throw Object.assign(new Error(''), { code: 'notJson' });
        const r = await api(`/api/import?name=${encodeURIComponent(f.name)}`, { method: 'POST', body: await f.text() });
        state.imp.results.push({ name: f.name, added: r.added, repeated: r.repeated });
      } catch (err) {
        state.imp.results.push({ name: f.name, code: err.code || 'other', msg: err.message });
      }
    }
    state.imp.busy = null;
    drop.classList.remove('busy');
    const done = state.imp.results.filter((r) => !r.code);
    const added = done.reduce((s, r) => s + r.added, 0);
    if (done.length < list.length) toast(t('imp.someBad'));
    else toast(added ? t('set.imported', { x: t('plays', { n: added }) }) : t('imp.nothing'));
    state.bounds = null;
    render();
    refreshSidebar();
  };
  input.onchange = () => input.files.length && handle(input.files);
  drop.ondragover = (e) => {
    e.preventDefault();
    drop.classList.add('over');
  };
  drop.ondragleave = () => drop.classList.remove('over');
  drop.ondrop = (e) => {
    e.preventDefault();
    drop.classList.remove('over');
    handle(e.dataTransfer.files);
  };
}

// ---------- history ----------
const mmss = (ms) => `${Math.floor(ms / 60000)}:${String(Math.round((ms % 60000) / 1000) % 60).padStart(2, '0')}`;
const via = (p) =>
  p.platform === 'elsewhere'
    ? 'away'
    : p.origin === 'pc'
      ? 'pc'
      : p.source === 'listenbrainz'
        ? 'lb'
        : p.source === 'sample'
          ? 'sample'
          : 'export';
function playRow(p) {
  const v = via(p);
  return `<li><a class="row" href="${trackHref(p.track, p.artist)}">
    <span class="time">${esc(fmtTime(p.ts))}</span>${cover(p.image, p.track)}
    <span class="t"><b>${esc(songName(p.track))}</b><span>${esc(p.artist)}</span></span>
    <span class="v">${mmss(p.ms)}${p.skipped ? ` · <span class="skip">${t('rec.skipped')}</span>` : ''}</span>
    <span class="via via-${v}" ${v === 'lb' || v === 'away' ? `title="${esc(t(`rec.viaHint.${v}`))}"` : ''}>${t(`rec.via.${v}`)}</span></a></li>`;
}
function dayTitle(ts) {
  const d = new Date(ts),
    today = new Date(),
    y = new Date();
  y.setDate(y.getDate() - 1);
  if (d.toDateString() === today.toDateString()) return t('his.today');
  if (d.toDateString() === y.toDateString()) return t('his.yesterday');
  return cap(fmtDate(ts, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }));
}
// Each day is a panel with its latest songs and its own "show more". Older days load on reaching the end of the page.
const PER_DAY = 10;
const DAYS_STEP = 7;
const historyState = { key: '', days: DAYS_STEP, shown: new Map() }; // what is open, so the periodic refresh keeps it
function dayHTML(d) {
  const rest = d.n - d.rows.length;
  const buttons = [
    rest > 0 && ['more', t('his.showMore', { n: Math.min(rest, PER_DAY) })],
    rest > PER_DAY && ['all', t('his.showAll', { n: d.n })],
    d.rows.length > PER_DAY && ['less', t('his.showLess')],
  ].filter(Boolean);
  return `<section class="panel s12 day" data-day="${d.day}">
    <header><h2>${esc(dayTitle(d.last))}</h2><span class="hint">${t('plays', { n: d.plays })} · ${dur(d.ms)}</span></header>
    <ol class="plays">${d.rows.map(playRow).join('')}</ol>
    ${buttons.length ? `<div class="day-more">${buttons.map(([act, label]) => `<button class="btn" data-act="${act}">${label}</button>`).join('')}</div>` : ''}
  </section>`;
}
async function viewHistory() {
  const r = range();
  const key = rangeLabel();
  if (!$('#history', app) || historyState.key !== key) Object.assign(historyState, { key, days: DAYS_STEP, shown: new Map() });
  const fill = async (d) => {
    const want = Math.min(historyState.shown.get(d.day) || PER_DAY, d.n);
    if (want > d.rows.length) d.rows = await api(`/api/recent?from=${d.first}&to=${d.last + 1}&limit=${want}`);
    else d.rows.length = Math.min(d.rows.length, want);
    return d;
  };
  const load = async (count, before) => {
    const list = await api(`/api/history?from=${r.from}&to=${r.to}&days=${count}${before ? `&before=${before}` : ''}`);
    return Promise.all(list.map(fill));
  };
  const [{ totals }, days] = await Promise.all([stats(r, 'totals'), load(historyState.days)]);
  let done = days.length < historyState.days;
  app.innerHTML = `<div class="${pageClass}">
    ${titlebar(t('his.title'), t('his.sub', { plays: t('plays', { n: totals.plays }), period: esc(inline(rangeLabel())) }), periodControls())}
    <div class="grid" id="history">${days.length ? days.map(dayHTML).join('') : `<section class="panel s12"><p class="empty">${t('empty.period')}</p></section>`}</div>
    <div id="history-end"></div></div>`;
  bindPeriod();

  const grid = $('#history', app);
  grid.onclick = async (e) => {
    const act = e.target.closest('[data-act]')?.dataset.act;
    if (!act) return;
    const old = e.target.closest('.day');
    const d = days.find((x) => x.day === old.dataset.day);
    const had = d.rows.length;
    historyState.shown.set(d.day, act === 'more' ? had + PER_DAY : act === 'all' ? d.n : PER_DAY);
    await fill(d);
    if (!old.isConnected) return;
    old.insertAdjacentHTML('afterend', dayHTML(d));
    const now = old.nextElementSibling;
    old.remove();
    if (act === 'less') {
      // the day may have shrunk far above: go back to its title
      if (now.getBoundingClientRect().top < 0) now.scrollIntoView({ block: 'start' });
      $('[data-act]', now)?.focus({ preventScroll: true });
    } else now.querySelectorAll('.plays .row')[had]?.focus({ preventScroll: true, focusVisible: false });
  };

  const end = $('#history-end', app);
  const observer = new IntersectionObserver(
    async ([entry]) => {
      if (!end.isConnected) return observer.disconnect();
      if (!entry.isIntersecting) return;
      observer.unobserve(end);
      let next;
      try {
        next = await load(DAYS_STEP, days.at(-1).day);
      } catch {
        // another try in a moment, if the end is still in view
        setTimeout(() => end.isConnected && observer.observe(end), 3000);
        return;
      }
      if (!end.isConnected) return;
      days.push(...next);
      historyState.days = days.length;
      grid.insertAdjacentHTML('beforeend', next.map(dayHTML).join(''));
      done = next.length < DAYS_STEP;
      if (!done) observer.observe(end); // fires again if the end is still in view
    },
    { root: app, rootMargin: '600px' },
  );
  if (!done) observer.observe(end);
}

// ---------- router ----------
const ROUTES = {
  overview: viewOverview,
  top: viewTop,
  habits: viewHabits,
  discover: viewDiscover,
  wrapped: viewWrapped,
  history: viewHistory,
  settings: viewSettings,
};
// Entering a section animates it in. Anything that redraws the section already open (period, tabs, order, periodic
// refresh) swaps the content at once: only the marker of the selector moves.
let pageClass = 'page enter';
const marks = () => [...app.querySelectorAll('.seg')].map((seg) => $('.on', seg)).map((b) => b && { x: b.offsetLeft, w: b.offsetWidth });
function slideMarks(before) {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const segs = [...app.querySelectorAll('.seg')];
  if (segs.length !== before.length) return;
  segs.forEach((seg, i) => {
    const on = $('.on', seg);
    const was = before[i];
    if (!on || !was || (was.x === on.offsetLeft && was.w === on.offsetWidth)) return;
    on.animate(
      [
        { left: `${was.x - on.offsetLeft}px`, width: `${was.w}px` },
        { left: 0, width: `${on.offsetWidth}px` },
      ],
      { duration: 200, easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)', pseudoElement: '::before' },
    );
  });
}
async function render() {
  const mine = ++turn;
  const inPlace = !!$('.page', app);
  const before = inPlace ? marks() : [];
  pageClass = inPlace ? 'page' : 'page enter';
  const [, view = 'overview', ...args] = location.hash.split('/');
  document.querySelectorAll('[data-nav]').forEach((a) => a.classList.toggle('on', a.dataset.nav === view));
  if (!app.innerHTML) skeleton();
  try {
    state.bounds ??= (await pageApi('/api/status')).bounds;
    if (view === 'artist') await viewArtist(decodeURIComponent(args[0]));
    else if (view === 'track') await viewTrack(decodeURIComponent(args[0]), decodeURIComponent(args.slice(1).join('/')));
    else if (!state.bounds.n && view !== 'settings') location.hash = '#/settings';
    else await (ROUTES[view] || viewOverview)();
    fitFigures();
    if (inPlace) slideMarks(before);
  } catch (e) {
    if (e !== STALE && mine === turn) failed(e);
  }
}
// Redraws the open section in place, keeping the scroll position. Skipped while the user
// is typing or has the period picker open, so nothing is interrupted.
let refreshing = false;
let drawn = '';
async function quietRefresh() {
  const picker = $('#picker', app);
  const busy = document.activeElement?.matches('input, textarea, select') || (picker && !picker.hidden);
  // Neither the Wrapped story nor the genre editor are interrupted.
  if (busy || refreshing || document.hidden || $('.wr, .genre-edit', app)) return;
  refreshing = true;
  try {
    // Nothing was written since the last time: the statistics are the same, so there is nothing to redraw.
    // Settings also shows the live state, which is not stored.
    const now = `${(await api('/api/status')).rev} ${new Date().toDateString()}`;
    if (now === drawn && $('.page', app) && !location.hash.startsWith('#/settings')) return;
    const top = app.scrollTop;
    await render();
    app.scrollTop = top;
    drawn = now;
  } catch {
    // the sidebar already tells when the data cannot be read
  } finally {
    refreshing = false;
  }
}
setInterval(quietRefresh, 30000);

window.addEventListener('hashchange', () => {
  app.innerHTML = '';
  app.scrollTo(0, 0);
  render();
});

// ---------- sidebar: texts, search and status ----------
function translateShell() {
  document.querySelectorAll('[data-i18n]').forEach((el) => {
    el.textContent = t(el.dataset.i18n);
  });
  document.querySelectorAll('[data-i18n-placeholder]').forEach((el) => {
    el.placeholder = t(el.dataset.i18nPlaceholder);
  });
  document.querySelectorAll('[data-i18n-label]').forEach((el) => {
    el.setAttribute('aria-label', t(el.dataset.i18nLabel));
    el.title = t(el.dataset.i18nLabel);
  });
}

let searchT;
const sInput = $('#search'),
  sBox = $('#search-results');
sInput.oninput = () => {
  clearTimeout(searchT);
  const q = sInput.value.trim();
  if (q.length < 2) {
    sBox.hidden = true;
    return;
  }
  searchT = setTimeout(async () => {
    const r = await api(`/api/search?q=${encodeURIComponent(q)}`).catch(() => null);
    if (!r || sInput.value.trim() !== q) return; // the user has kept typing
    sBox.innerHTML =
      (r.artists.length
        ? `<h4>${t('search.artists')}</h4>${r.artists.map((a) => `<a href="${artistHref(a.name)}"><span>${esc(a.name)}</span><small>${dur(a.ms, true)}</small></a>`).join('')}`
        : '') +
        (r.tracks.length
          ? `<h4>${t('search.tracks')}</h4>${r.tracks.map((x) => `<a href="${trackHref(x.name, x.artist)}"><span>${esc(songName(x.name))} <small>${esc(x.artist)}</small></span><small>${dur(x.ms, true)}</small></a>`).join('')}`
          : '') || `<p class="empty">${t('search.none')}</p>`;
    sBox.hidden = false;
  }, 180);
};
sInput.onkeydown = (e) => {
  if (e.key === 'Enter') sBox.querySelector('a')?.click();
  if (e.key === 'Escape') {
    sBox.hidden = true;
    sInput.blur();
  }
};
sBox.onclick = () => {
  sBox.hidden = true;
  sInput.value = '';
};
document.addEventListener('click', (e) => {
  if (!e.target.closest('.search')) sBox.hidden = true;
});
document.addEventListener('keydown', (e) => {
  if (e.key === '/' && document.activeElement.tagName !== 'INPUT') {
    e.preventDefault();
    sInput.focus();
  }
});

// What the import left to do (covers, photos, genres, years) and how far it is; small jobs are not shown.
const bigWork = (w) => (w && w.total >= 20 ? w : null);
const meter = (part) => `<span class="meter"><i style="width:${Math.min(100, Math.round(part * 100))}%"></i></span>`;
function importHTML() {
  const im = state.imp;
  let h = '';
  if (im?.busy)
    h += `<div class="work"><div class="work-top"><span>${t('imp.reading', { name: esc(im.busy.name) })}</span><b>${im.busy.i} / ${im.busy.n}</b></div>
      ${meter((im.busy.i - 1) / im.busy.n)}</div>`;
  if (im?.results.length && !im.busy) {
    const ok = im.results.filter((r) => !r.code);
    const added = ok.reduce((s, r) => s + r.added, 0);
    const head = !ok.length ? t('imp.none') : added ? t('set.imported', { x: t('plays', { n: added }) }) : t('imp.nothing');
    h += `<p class="imp-total">${head}</p><ul class="imp-files">${im.results
      .map(
        (r) =>
          `<li class="${r.code ? 'bad' : ''}"><span>${esc(r.name)}</span><span>${
            r.code
              ? t(`imp.err.${r.code}`, { msg: esc(r.msg) })
              : r.added
                ? t('imp.added', { x: num(r.added) }) + (r.repeated ? ` · ${t('imp.repeated', { x: num(r.repeated) })}` : '')
                : t('imp.already')
          }</span></li>`,
      )
      .join('')}</ul>`;
  }
  const w = bigWork(state.work);
  if (w)
    h += `<div class="work"><div class="work-top"><span>${t(`work.${w.step}`)}</span><b>${num(w.done)} / ${num(w.total)}</b></div>
      ${meter(w.done / w.total)}<p class="note">${t('work.note')}</p></div>`;
  return h || `<p class="note" style="margin:12px 0 0">${t('set.importNote')}</p>`;
}
const paintImport = () => {
  const out = $('#import-out');
  if (out) out.innerHTML = importHTML();
};

// A new version is downloaded: one click restarts Sonar into it.
window.sonar?.onUpdateReady?.((v) => {
  state.update = v;
  refreshSidebar();
});
window.sonar?.appInfo?.().then((i) => {
  if (i?.updateReady) {
    state.update = i.updateReady;
    refreshSidebar();
  }
});
document.addEventListener('click', (e) => {
  const b = e.target.closest('.side-update');
  if (!b) return;
  b.disabled = true;
  b.textContent = t('update.installing');
  window.sonar?.installUpdate?.();
});

let workTimer = null;
async function refreshSidebar() {
  clearTimeout(workTimer);
  try {
    const s = await api('/api/status');
    const was = state.work;
    state.work = s.work;
    if (!state.imp?.busy) paintImport();
    // while it works, the progress moves every few seconds; when it ends, the new covers are shown
    if (s.work) workTimer = setTimeout(refreshSidebar, 2000);
    else if (was) quietRefresh();
    const w = bigWork(s.work);
    // New plays arrived (from this PC, ListenBrainz or an import): redraw the open section so it shows them,
    // unless the user is typing in a field or has the period picker open.
    const grew = state.bounds && s.bounds.n !== state.bounds.n;
    state.bounds = s.bounds;
    if (grew) quietRefresh();
    const ago = s.bounds.last ? Math.floor((Date.now() - s.bounds.last) / DAY) : null;
    const live = !!s.listenbrainzUser || s.pcActive;
    $('#sync-status').innerHTML =
      `<div><span class="dot ${live || (ago != null && ago <= 35) ? 'ok' : ''}"></span><b>${t('plays', { n: s.bounds.n })}</b></div>
      ${
        s.nowPlaying?.playing
          ? `<span class="np">${t('sidebar.playing', { title: esc(songName(s.nowPlaying.title)) })}</span>`
          : live
            ? `${t('sidebar.live')}${s.lastSync ? ` · ${fmtTime(s.lastSync)}` : ''}`
            : s.bounds.last
              ? `${t('sidebar.until', { date: fmtDate(s.bounds.last) })}${ago > 35 ? `<br>${t('sidebar.old')}` : ''}`
              : t('sidebar.empty')
      }${
        w
          ? `<a class="side-work" href="#/settings"><span>${t(`work.short.${w.step}`)}</span><b>${Math.floor((w.done / w.total) * 100)} %</b>${meter(w.done / w.total)}</a>`
          : ''
      }${state.update ? `<button class="side-update" type="button"><span>${t('update.ready', { v: esc(state.update) })}</span><b>${t('update.restart')}</b></button>` : ''}`;
  } catch {
    $('#sync-status').textContent = t('sidebar.down');
  }
}

// tooltip for the heatmap and the calendar
const tip = $('#tooltip');
document.addEventListener('mouseover', (e) => {
  const el = e.target.closest('[data-tip]');
  if (!el) {
    tip.hidden = true;
    return;
  }
  tip.textContent = el.dataset.tip;
  tip.hidden = false;
});
document.addEventListener('mousemove', (e) => {
  if (!tip.hidden) {
    tip.style.left = `${e.clientX + 12}px`;
    tip.style.top = `${e.clientY + 14}px`;
  }
});

function toast(msg, where = document.body) {
  const el = document.createElement('div');
  el.className = 'toast';
  el.textContent = msg;
  where.appendChild(el);
  setTimeout(() => el.remove(), 3200);
}

(async () => {
  const cfg = await api('/api/settings').catch(() => ({ language: 'en' }));
  I18N.set(cfg.language || 'en');
  translateShell();
  refreshSidebar();
  setInterval(refreshSidebar, 15000);
  render();
})();
