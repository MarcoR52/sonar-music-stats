// Sonar's charts: small, dependency-free SVG bar and line charts.
//   Charts.bars(el, { labels, values, format, tickFormat, highlight, xAt, height })
//   Charts.line(el, { labels, values, name, format, tickFormat, xAt, height })
// Colours come from CSS variables: --accent (highlighted data), --chart-2 (other bars), --grid, --axis-ink, --raised.
(() => {
  const NS = 'http://www.w3.org/2000/svg';
  const el = (tag, attrs = {}, parent) => {
    const n = document.createElementNS(NS, tag);
    for (const [k, v] of Object.entries(attrs)) if (v != null) n.setAttribute(k, v);
    if (parent) parent.appendChild(n);
    return n;
  };
  const text = (parent, str, attrs) => {
    const n = el('text', attrs, parent);
    n.textContent = str;
    return n;
  };

  // "Nice" ticks: steps of 1, 2, 2.5 or 5 × 10^n, with the top above the largest value.
  function ticks(max, count = 4) {
    if (!(max > 0)) return [0, 1];
    const raw = max / count,
      mag = 10 ** Math.floor(Math.log10(raw));
    const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw);
    const out = [];
    for (let v = 0; v <= max + step * 0.001; v += step) out.push(+v.toFixed(10));
    if (out[out.length - 1] < max) out.push(+(out[out.length - 1] + step).toFixed(10));
    return out;
  }

  // Which x labels to print so they never overlap.
  function labelIndices(n, width, xAt) {
    if (xAt) return new Set(xAt.filter((i) => i >= 0 && i < n));
    const fit = Math.max(2, Math.floor(width / 70));
    const step = Math.max(1, Math.ceil(n / fit));
    const set = new Set();
    for (let i = 0; i < n; i += step) set.add(i);
    return set;
  }

  function frame(host, { labels, values, tickFormat, height = 220, xAt }) {
    host.innerHTML = '';
    host.classList.add('chart');
    const W = Math.max(240, host.clientWidth || 600),
      H = height;
    const pad = { l: 44, r: 8, t: 10, b: 26 };
    const svg = el('svg', { viewBox: `0 0 ${W} ${H}`, width: '100%', height: H, role: 'img' }, host);
    const ys = ticks(Math.max(...values, 0));
    const top = ys[ys.length - 1] || 1;
    const plotW = W - pad.l - pad.r,
      plotH = H - pad.t - pad.b;
    const y = (v) => pad.t + plotH - (v / top) * plotH;
    const css = getComputedStyle(host);
    for (const v of ys) {
      el(
        'line',
        { x1: pad.l, x2: W - pad.r, y1: y(v), y2: y(v), stroke: css.getPropertyValue('--grid').trim() || '#2a2a2a', 'stroke-width': 1 },
        svg,
      );
      text(svg, (tickFormat || String)(v), { x: pad.l - 8, y: y(v) + 4, 'text-anchor': 'end', 'font-size': 11, fill: 'var(--axis-ink)' });
    }
    const show = labelIndices(labels.length, plotW, xAt);
    return { svg, W, H, pad, plotW, plotH, y, show };
  }

  // A floating tooltip that follows the pointer over the plot.
  function tooltip(host, svg, hit) {
    const tip = document.createElement('div');
    tip.className = 'chart-tip';
    tip.hidden = true;
    host.appendChild(tip);
    svg.addEventListener('mousemove', (e) => {
      const r = svg.getBoundingClientRect();
      const res = hit((e.clientX - r.left) * (svg.viewBox.baseVal.width / r.width));
      if (!res) {
        tip.hidden = true;
        return;
      }
      tip.textContent = res;
      tip.hidden = false;
      const hr = host.getBoundingClientRect();
      tip.style.left = `${Math.min(e.clientX - hr.left + 12, hr.width - tip.offsetWidth - 4)}px`;
      tip.style.top = `${e.clientY - hr.top - 36}px`;
    });
    svg.addEventListener('mouseleave', () => {
      tip.hidden = true;
    });
  }

  function bars(host, opts) {
    if (!host) return;
    const { labels, values, format = String, highlight = null } = opts;
    const f = frame(host, opts);
    const n = values.length,
      slot = f.plotW / n,
      w = Math.max(2, Math.min(36, slot * 0.62));
    values.forEach((v, i) => {
      const x = f.pad.l + i * slot + (slot - w) / 2,
        yy = f.y(v);
      el(
        'rect',
        {
          x,
          y: yy,
          width: w,
          height: Math.max(0, f.pad.t + f.plotH - yy),
          rx: 2,
          fill: i === highlight ? 'var(--accent)' : 'var(--chart-2)',
          opacity: i === highlight ? 1 : 0.55,
        },
        f.svg,
      );
      if (f.show.has(i))
        text(f.svg, labels[i], { x: x + w / 2, y: f.H - 8, 'text-anchor': 'middle', 'font-size': 11, fill: 'var(--axis-ink)' });
    });
    f.svg.setAttribute('aria-label', labels.map((l, i) => `${l}: ${format(values[i])}`).join(', '));
    tooltip(host, f.svg, (x) => {
      const i = Math.floor((x - f.pad.l) / slot);
      return i >= 0 && i < n ? `${labels[i]}: ${format(values[i])}` : null;
    });
  }

  function line(host, opts) {
    if (!host) return;
    const { labels, values, format = String, name = '' } = opts;
    const f = frame(host, opts);
    const n = values.length,
      step = n > 1 ? f.plotW / (n - 1) : 0;
    const pts = values.map((v, i) => [f.pad.l + i * step, f.y(v)]);
    const d = pts.map((p, i) => `${i ? 'L' : 'M'}${p[0].toFixed(1)},${p[1].toFixed(1)}`).join('');
    el(
      'path',
      { d: `${d}L${pts[n - 1][0]},${f.pad.t + f.plotH}L${pts[0][0]},${f.pad.t + f.plotH}Z`, fill: 'var(--accent)', opacity: 0.12 },
      f.svg,
    );
    el(
      'path',
      { d, fill: 'none', stroke: 'var(--accent)', 'stroke-width': 2, 'stroke-linejoin': 'round', 'stroke-linecap': 'round' },
      f.svg,
    );
    labels.forEach((l, i) => {
      if (f.show.has(i))
        text(f.svg, l, {
          x: f.pad.l + i * step,
          y: f.H - 8,
          'text-anchor': i === 0 ? 'start' : i === n - 1 ? 'end' : 'middle',
          'font-size': 11,
          fill: 'var(--axis-ink)',
        });
    });
    const dot = el('circle', { r: 4, fill: 'var(--accent)', visibility: 'hidden' }, f.svg);
    f.svg.setAttribute('aria-label', `${name}: ${labels[0]} – ${labels[n - 1]}`);
    tooltip(host, f.svg, (x) => {
      const i = Math.max(0, Math.min(n - 1, Math.round((x - f.pad.l) / (step || 1))));
      dot.setAttribute('cx', pts[i][0]);
      dot.setAttribute('cy', pts[i][1]);
      dot.setAttribute('visibility', 'visible');
      return `${labels[i]}: ${format(values[i])}`;
    });
    f.svg.addEventListener('mouseleave', () => dot.setAttribute('visibility', 'hidden'));
  }

  window.Charts = { bars, line };
})();
