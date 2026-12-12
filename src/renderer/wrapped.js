// Wrapped: the period told as a story. This file is the player (time, buttons, games and sharing); what it shows is in
// wrapped-screens.js.

const WR_ICONS = Object.fromEntries(
  Object.entries({
    pause: '<path d="M8 5v14M16 5v14"/>',
    play: '<path d="M8 5.5v13l10.5-6.5z"/>',
    share: '<path d="M12 15V4M7.5 8 12 3.5 16.5 8M5 13v6.5h14V13"/>',
    full: '<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>',
  }).map(([k, p]) => [k, `<svg viewBox="0 0 24 24" aria-hidden="true">${p}</svg>`]),
);

let wrActive = null; // the story on screen: the keyboard talks to it

function wrPlayer(root, d, label, whole) {
  const guess = {};
  const screens = wrScreens(d, label, whole, guess);
  const chapters = [...new Set(screens.map((s) => s.chapter))];
  for (const x of [...d.tracks, ...d.artists, ...d.albums, ...d.artistTracks, ...d.dayTracks]) loadArt(x.image);
  for (const x of [d.tracks[0], d.artists[0], d.albums[0]]) if (x) loadArt(x.image, true);
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const button = (act, key) => `<button data-do="${act}" aria-label="${t(key)}" title="${t(key)}">${WR_ICONS[act]}</button>`;
  root.innerHTML = `<canvas role="img"></canvas>
    <div class="wr-bars">${chapters
      .map((c) => `<button data-chapter="${c}" aria-label="${t(`wr.ch.${c}`)}" title="${t(`wr.ch.${c}`)}"></button>`)
      .join('')}</div>
    <div class="wr-over"></div>
    <div class="wr-tools">${button('pause', 'wr.pause')}${button('share', 'wr.shareBtn')}${button('full', 'wr.full')}</div>
    <div class="wr-share" role="dialog" aria-label="${t('wr.shareBtn')}" hidden></div>
    <p class="sr-only" aria-live="polite"></p>`;
  const canvas = $('canvas', root);
  const g = canvas.getContext('2d');
  const over = $('.wr-over', root);
  const shareBox = $('.wr-share', root);
  const pauseButton = $('[data-do="pause"]', root);

  let at = 0; // screen
  let time = 0; // seconds on this screen
  let last = 0;
  let paused = false;
  let held = false; // a finger or the mouse is down on it
  let answered = 0; // when the question of this screen was answered
  let before = null; // picture of the previous screen while the new one takes its place
  let stale = true; // something changed while nothing moves
  let W = 0;
  let H = 0;

  const waiting = () => screens[at].hold || (screens[at].ask && guess[screens[at].ask] == null);

  function go(n, dir) {
    if (n < 0 || n >= screens.length || n === at) return;
    if (!calm) {
      const picture = document.createElement('canvas');
      picture.width = canvas.width;
      picture.height = canvas.height;
      picture.getContext('2d').drawImage(canvas, 0, 0);
      before = { picture, dir };
    }
    at = n;
    time = 0;
    answered = 0;
    showScreen();
  }
  const next = () => go(at + 1, 1);
  const prev = () => go(at - 1, -1);

  function showPause() {
    const key = paused ? 'wr.play' : 'wr.pause';
    pauseButton.innerHTML = paused ? WR_ICONS.play : WR_ICONS.pause;
    pauseButton.title = t(key);
    pauseButton.setAttribute('aria-label', t(key));
  }
  // Everything that is not drawn: bars, buttons and the texts for screen readers.
  function showScreen() {
    const s = screens[at];
    const [ground, text] = WR_COLORS[s.chapter];
    root.style.setProperty('--wr-ink', text);
    root.style.setProperty('--wr-ground', ground);
    root.dataset.screen = s.id;
    const now = chapters.indexOf(s.chapter);
    root.querySelectorAll('[data-chapter]').forEach((b, i) => {
      b.setAttribute('aria-current', i === now);
    });
    showPause();
    pauseButton.hidden = !!s.hold;
    $('.wr-tools [data-do="share"]', root).hidden = !!s.ask || s.hold;
    if (s.id === 'cover') over.innerHTML = `<button class="wr-btn" data-do="start">${t('wr.start')}</button>`;
    else if (s.id === 'summary')
      over.innerHTML = `<button class="wr-btn" data-do="share">${t('wr.shareBtn')}</button><button class="wr-btn alt" data-do="again">${t('wr.again')}</button>`;
    else if (s.ask === 'age') {
      const v = guess.age || 30;
      over.innerHTML = `<div class="wr-bet"><output>${v}</output>
        <input type="range" min="10" max="90" value="${v}" aria-label="${t('wr.ageAsk')}">
        <button class="wr-btn" data-do="bet">${t('wr.ageBet')}</button></div>`;
      $('input', over).oninput = (e) => ($('output', over).textContent = e.target.value);
    } else if (s.ask) showOptions(s.ask);
    else over.innerHTML = '';
    const said = spoken(s);
    $('.sr-only', root).textContent = said;
    canvas.setAttribute('aria-label', said);
    stale = true;
  }
  function spoken({ id, chapter }) {
    const names = (arr) =>
      arr
        .slice(0, 5)
        .map((x) => x.name)
        .join(', ');
    const { totals: tt, peaks } = d;
    const say = {
      minutes: () => `${num(Math.round(tt.ms / 60000))} ${t('wr.minutes')}`,
      genres: () => `${num(d.genres.count)} ${t('wr.genresN', { n: d.genres.count })}`,
      topGenres: () => `${t('wr.yourGenres')}: ${names(d.genres.top)}`,
      ageAsk: () => t('wr.ageAsk'),
      age: () => `${t('wr.ageIs')}: ${d.age.age}`,
      tracks: () => `${num(tt.tracks)} ${t('wr.tracksN', { n: tt.tracks })}`,
      guessTrack: () => t('wr.guessTrack'),
      track: () => `${t('wr.track')}: ${d.tracks[0].name}, ${d.tracks[0].artist}`,
      topTracks: () => `${t('wr.topTracks')}: ${names(d.tracks)}`,
      albums: () => `${num(tt.albums)} ${t('wr.albumsN', { n: tt.albums })}`,
      album: () => `${t('wr.album')}: ${d.albums[0].name}`,
      artists: () => `${num(tt.artists)} ${t('wr.artistsN', { n: tt.artists })}`,
      guessArtist: () => t('wr.guessArtist'),
      artist: () => `${t('wr.artist')}: ${d.artists[0].name}`,
      topArtists: () => `${t('wr.topArtists')}: ${names(d.artists)}`,
      hour: () => `${t('wr.hour')}: ${peaks.hour.h}:00`,
      day: () => `${t('wr.bestDay')}: ${fmtDay(peaks.day.d)}`,
    }[id];
    return say ? say() : t(`wr.ch.${chapter}`);
  }

  // The number one and two others of the top ten, in an order that gives nothing away.
  function showOptions(kind) {
    const all = kind === 'track' ? d.tracks : d.artists;
    const second = 1 + (d.totals.plays % (all.length - 1));
    const third = second === 1 ? 2 : 1;
    const pick = [0, second, third].sort((a, b) => hue(`${all[a].name}?`) - hue(`${all[b].name}?`) || a - b);
    const chosen = guess[kind];
    const done = chosen != null;
    over.innerHTML = `${done ? `<p class="wr-verdict">${t(chosen === 0 ? 'wr.hit' : 'wr.miss')}</p>` : ''}<div class="wr-options">${pick
      .map((i) => {
        const mark = !done ? '' : i === 0 ? 'right' : 'off';
        const under = done
          ? `${t('wr.place', { n: i + 1 })}${i === chosen ? ` · ${t('wr.yours')}` : ''}`
          : kind === 'track'
            ? esc(shortList(all[i].artists))
            : '';
        return `<button data-pick="${i}" class="${mark}" ${done ? 'disabled' : ''}>${cover(all[i].image, all[i].name, kind === 'artist')}<b>${esc(noVersion(all[i].name))}</b><span>${under}</span></button>`;
      })
      .join('')}</div>`;
  }

  function paint() {
    const s = screens[at];
    s.draw(g, wrFrame(g, W, H, calm ? 26 : time, s.chapter, s.light));
    if (before) leave();
    bars();
  }
  function leave() {
    // The previous screen leaves in horizontal bands, one after another.
    const bands = 6;
    const { picture, dir } = before;
    const h = picture.height / bands;
    let moving = false;
    for (let i = 0; i < bands; i++) {
      const k = clamp((time - (dir > 0 ? i : bands - 1 - i) * 0.06) / 0.55);
      if (k >= 1) continue;
      moving = true;
      g.drawImage(picture, 0, i * h, picture.width, h, -dir * k ** 3 * W, (i * H) / bands, W, H / bands + 0.5);
    }
    if (!moving) before = null;
  }
  // The progress bar, drawn in whole pixels of the screen. The buttons over it are invisible.
  function bars() {
    const s = screens[at];
    const now = chapters.indexOf(s.chapter);
    const mine = screens.filter((x) => x.chapter === s.chapter);
    const done = s.id === 'summary' ? 1 : (mine.indexOf(s) + (waiting() ? 0 : clamp(time / s.secs))) / mine.length;
    const scale = canvas.width / W;
    const px = (v) => Math.round(v * scale);
    const [h, gap, side] = [px(4), px(6), px(16)];
    const w = (canvas.width - side * 2 - gap * (chapters.length - 1)) / chapters.length;
    g.save();
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.fillStyle = WR_COLORS[s.chapter][1];
    chapters.forEach((_, i) => {
      const x = Math.round(side + i * (w + gap));
      const fill = i < now ? 1 : i > now ? 0 : done;
      for (const [k, alpha] of [
        [1, 0.28],
        [fill, 1],
      ]) {
        if (!k) continue;
        g.globalAlpha = alpha;
        g.beginPath();
        g.roundRect(x, px(18), Math.max(h, Math.round(w * k)), h, h / 2);
        g.fill();
      }
    });
    g.restore();
  }
  function frame(now) {
    if (!canvas.isConnected) {
      if (wrActive?.root === root) wrActive = null;
      return watch.disconnect();
    }
    const step = Math.min(0.05, (now - last) / 1000 || 0);
    last = now;
    const stopped = (paused || held || !shareBox.hidden) && !before;
    if (!stopped) {
      time += step;
      const s = screens[at];
      if (!waiting() && !paused && time > (s.ask ? answered + 2.8 : s.secs)) next();
    }
    if (!stopped || stale) paint();
    stale = false;
    requestAnimationFrame(frame);
  }

  function openShare() {
    const s = screens[at];
    const kinds = s.id === 'summary' ? ['summary'] : ['screen', 'summary'];
    const show = (kind) => {
      shareBox.still = wrStill(kind === 'summary' ? screens.at(-1) : s);
      shareBox.innerHTML = `<div class="wr-sheet"><div class="wr-preview"></div><div class="wr-side">
        <h2>${t('wr.shareTitle')}</h2><p>${t('wr.shareSub')}</p>
        ${
          kinds.length > 1
            ? `<div class="seg">${kinds.map((k) => `<button data-still="${k}" class="${k === kind ? 'on' : ''}" aria-pressed="${k === kind}">${t(`wr.still.${k}`)}</button>`).join('')}</div>`
            : ''
        }
        <div class="wr-acts"><button class="btn primary" data-do="copy">${t('wr.copy')}</button><button class="btn" data-do="save">${t('wr.save')}</button></div>
        <button class="btn close" data-do="close">${t('wr.close')}</button></div></div>`;
      $('.wr-preview', shareBox).append(shareBox.still);
    };
    shareBox.show = show;
    show(kinds[0]);
    shareBox.hidden = false;
    $('[data-do="copy"]', shareBox).focus({ focusVisible: false });
  }
  const png = () => new Promise((done) => shareBox.still.toBlob(done, 'image/png'));

  const actions = {
    start: next,
    again: () => {
      for (const k of Object.keys(guess)) delete guess[k];
      go(0, -1);
    },
    pause: () => {
      paused = !paused;
      showPause();
    },
    full: () => (document.fullscreenElement ? document.exitFullscreen() : root.requestFullscreen()),
    share: openShare,
    close: () => (shareBox.hidden = true),
    bet: () => {
      guess.age = Number($('input', over).value);
      next();
    },
    copy: async () => {
      try {
        await navigator.clipboard.write([new ClipboardItem({ 'image/png': await png() })]);
        toast(t('wr.copied'), root);
      } catch {
        toast(t('wr.copyFailed'), root);
      }
    },
    save: async () => {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(await png());
      a.download = `sonar-wrapped-${isoDay(new Date())}.png`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 60000);
    },
  };

  root.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (b?.dataset.do) actions[b.dataset.do]();
    else if (b?.dataset.still) shareBox.show(b.dataset.still);
    else if (b?.dataset.chapter) {
      const n = screens.findIndex((s) => s.chapter === b.dataset.chapter);
      go(n, n > at ? 1 : -1);
    } else if (b?.dataset.pick) {
      guess[screens[at].ask] = Number(b.dataset.pick);
      answered = time;
      showOptions(screens[at].ask);
    } else if (e.target === shareBox) actions.close();
  });
  // A short press on the picture goes forward, or back on its left side; a long one holds the story.
  let pressed = 0;
  canvas.addEventListener('pointerdown', (e) => {
    pressed = performance.now();
    held = true;
    canvas.setPointerCapture(e.pointerId);
  });
  canvas.addEventListener('pointerup', (e) => {
    held = false;
    if (performance.now() - pressed > 280 || screens[at].id === 'cover') return;
    if (e.offsetX < W * 0.3) prev();
    else next();
  });
  canvas.addEventListener('pointercancel', () => (held = false));

  const watch = new ResizeObserver(() => {
    const scale = Math.min(2, devicePixelRatio || 1);
    W = root.clientWidth;
    H = root.clientHeight;
    canvas.width = Math.round(W * scale);
    canvas.height = Math.round(H * scale);
    g.setTransform(scale, 0, 0, scale, 0, 0);
    before = null;
    paint();
  });
  showScreen();
  watch.observe(root);
  wrArtLoaded = () => (stale = true);
  wrActive = {
    root,
    key(e) {
      if (!shareBox.hidden) {
        if (e.key !== 'Escape') return false;
        actions.close();
      } else if (e.key === 'ArrowRight') next();
      else if (e.key === 'ArrowLeft') prev();
      else if (e.key === ' ' && !document.activeElement?.closest('button, a')) screens[at].id === 'cover' ? next() : actions.pause();
      else if (e.key.toLowerCase() === 'f') actions.full();
      else return false;
      return true;
    },
    // For the README screenshots: one screen, finished and still.
    show(id) {
      at = Math.max(
        0,
        screens.findIndex((s) => s.id === id),
      );
      time = 26;
      paused = true;
      before = null;
      showScreen();
      paint(); // now, even if the window is covered and gets no frames
    },
    ids: () => screens.map((s) => s.id),
    still: (id) => wrStill(screens.find((s) => s.id === id)),
  };
  requestAnimationFrame(frame);
}

document.addEventListener('keydown', (e) => {
  if (!wrActive || e.ctrlKey || e.altKey || e.metaKey || e.target.matches('input, textarea, select')) return;
  if (wrActive.key(e)) e.preventDefault();
});

const isoDay = (x) => `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`;

async function viewWrapped() {
  const whole = state.wrapped === 'all';
  const now = Date.now() + 1;
  const from = whole ? state.bounds.first : now - 365 * DAY;
  const d = await pageApi(`/api/wrapped?from=${from}&to=${now}`);
  const label = `${fmtDate(Math.max(from, state.bounds.first))} – ${fmtDate(now)}`;
  const mode = (k, on) => `<button data-wr="${k}" class="${on ? 'on' : ''}" aria-pressed="${on}">${t(`wr.mode.${k}`)}</button>`;
  const modes = `<div class="controls period"><div class="seg" role="group" aria-label="${t('period.label')}">${mode('year', !whole)}${mode('all', whole)}</div></div>`;
  const enough = d.totals.plays >= 10;
  app.innerHTML = `<div class="${pageClass} wr-page">${titlebar(t('wr.title'), t('wr.sub'), modes)}
    ${enough ? '<section class="wr"></section>' : `<section class="panel"><p class="empty">${t('wr.soon')}</p></section>`}</div>`;
  app.querySelectorAll('[data-wr]').forEach(
    (b) =>
      (b.onclick = () => {
        state.wrapped = b.dataset.wr;
        render();
      }),
  );
  if (enough) wrPlayer($('.wr', app), d, label, whole);
}
