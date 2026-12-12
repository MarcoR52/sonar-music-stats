<div align="center">

<img src="build/icon.png" width="96" alt="Sonar logo">

# Sonar

**Your Spotify listening stats on your desktop, any day of the year — kept forever.**

[![CI](https://github.com/MarcoR52/sonar-music-stats/actions/workflows/ci.yml/badge.svg)](https://github.com/MarcoR52/sonar-music-stats/actions/workflows/ci.yml)
[![Latest release](https://img.shields.io/github/v/release/MarcoR52/sonar-music-stats)](https://github.com/MarcoR52/sonar-music-stats/releases/latest)
[![License: MIT](https://img.shields.io/badge/license-MIT-green.svg)](LICENSE)
![Platform: Windows](https://img.shields.io/badge/platform-Windows%2010%20%7C%2011-blue)

English · [Español](README.es.md)

<img src="docs/screenshots/overview.png" alt="Sonar overview: listening time, top artists, songs and albums, highlights and a listening heatmap" width="100%">

</div>

Spotify Wrapped comes once a year and most stats sites only show a short list. Sonar is a Windows app that keeps
**your whole listening history on your own PC** and turns it into a full dashboard you can open any time.

## Features

- **Any period:** week, month, year, all time or a custom range, with a calendar picker to jump anywhere.
- **Top lists:** your top 50 artists, songs, albums and genres, by time or by plays, with real cover art.
- **Habits:** a GitHub-style yearly calendar, a weekday × hour heatmap, streaks, sessions, skip rate, shuffle and devices.
- **Discovery:** new artists per month, milestones, "obsessions" (days in a row on one song) and forgotten favourites.
- **History:** every play, grouped by day, with its time, how long you listened and where it came from (this PC or another device).
- **Artist and song pages:** monthly evolution, when you play them, first and last listen, and their all-time rank.
- **Wrapped, whenever you want:** your last 365 days (or your whole history) as an animated story, with guessing games,
  your musical age and a vertical image of any screen to share.
- **Live capture:**
  - **On this PC, instantly.** Sonar reads what Spotify is playing from the Windows media controls and saves each song when it ends.
  - **On your phone and tablet**, through [ListenBrainz](https://listenbrainz.org), even while the PC is off.
- **Your full history** from Spotify's free *Extended streaming history* export, merged with live data without duplicates.
- **Private by design:** everything is stored in a local SQLite database. No account, no server and no open network port.
- **English and Spanish.**

<table>
  <tr>
    <td><img src="docs/screenshots/habits.png" alt="Habits: yearly calendar, heatmap and streaks"></td>
    <td><img src="docs/screenshots/wrapped.png" alt="Wrapped: your year as an animated story"></td>
  </tr>
  <tr>
    <td><img src="docs/screenshots/top.png" alt="Top 50 artists"></td>
    <td><img src="docs/screenshots/discover.png" alt="Discovery: new artists per month and milestones"></td>
  </tr>
</table>

<sub>The screenshots use invented sample data.</sub>

## Install

1. Download **`Sonar-Setup-x.y.z.exe`** from the [latest release](https://github.com/MarcoR52/sonar-music-stats/releases/latest).
2. Run it. The installer is not code-signed yet, so Windows SmartScreen shows *"Windows protected your PC"*:
   click **More info → Run anyway**. No administrator rights are needed.
3. Sonar opens, lives in the system tray and can start with Windows (Settings → *Start with Windows*).
   It updates itself when a new version is published.

Requires Windows 10 or 11 (64-bit). Live capture on the PC works with the Spotify desktop app.

## Getting your data in

Sonar starts empty. Combine any of these sources; overlapping plays are only counted once.

| Source | What it adds | Setup |
| --- | --- | --- |
| **Spotify export** | Your entire history since you created your account, with skips, shuffle and device | On spotify.com → *Account → Privacy*, request the **Extended streaming history**. It arrives by email within a few days; drop the `Streaming_History_Audio_*.json` files into *Settings*. |
| **This PC** | What you play in the Spotify desktop app, the moment each song ends | Nothing to set up. |
| **ListenBrainz** | What you play on other devices, even with the PC off | Create a free account on [listenbrainz.org](https://listenbrainz.org), connect Spotify (and Last.fm, optional) under *Settings → Connect services*, then add your user in Sonar's *Settings*. |

<details>
<summary><b>Optional: faster imports from Last.fm</b></summary>

ListenBrainz imports Last.fm scrobbles through a queue that can take hours. Reconnecting Last.fm on its website moves
you to the front of the queue. If you paste your listenbrainz.org session cookie in *Settings*, Sonar does that for
you every 15 minutes, so phone plays reach the dashboard within about 15–25 minutes.

The cookie gives access to your ListenBrainz account. It is stored only in Sonar's local database, never shown in the
interface again and only sent to listenbrainz.org.

</details>

## How it works

```
Spotify export (JSON) ──┐
Windows media controls ─┼─► de-duplication ─► SQLite (on this PC) ─► statistics ─► dashboard
ListenBrainz API ───────┘
```

- **Desktop app:** [Electron](https://www.electronjs.org). The interface and the data are served through a private
  `sonar://` protocol inside the app, so no network port is ever opened.
- **Storage:** Node's built-in SQLite (`node:sqlite`). A single file in `%APPDATA%\Sonar`.
- **No runtime dependencies** besides the auto-updater: plain JavaScript, hand-made SVG charts, no frameworks.
- **De-duplication:** each service reports a different time for the same play (start or end of the song).
  Plays of the same song from different sources within one song length are merged. Two plays in a row from the same
  source are a real repeat and both count. Collaborations count for every credited artist.
- **Artwork:** covers come from Spotify's public oEmbed endpoint, using the track ids in your data. Artist photos and
  missing covers come from Deezer's public search.
- **Genres:** from [MusicBrainz](https://musicbrainz.org), then Wikidata, then iTunes and Deezer. You can correct
  them in each artist's page. No API keys are needed.

## Development

Requires [Node.js](https://nodejs.org) 22.13 or newer.

```bash
npm install
npm start              # run the app
npm test               # unit tests (node:test)
npm run format         # Prettier
npm run screenshots    # regenerate docs/screenshots from sample data
npm run dist           # build the Windows installer into dist/
```

```
src/
  main/       Electron main process: window, tray, sonar:// protocol, auto-update
  server/     database, statistics, import, ListenBrainz, artwork, live PC capture
  renderer/   the interface (HTML, CSS, JavaScript, SVG charts, translations)
test/         unit tests
scripts/dev/  sample data and screenshot tools
```

Releases are built by GitHub Actions: pushing a tag such as `v1.0.1` builds the installer and publishes it.

## Privacy

Your listening history never leaves your PC. Sonar only connects to:

- **ListenBrainz**, to read your public listening history (only if you add your user).
- **Spotify's oEmbed endpoint** and **Deezer's search**, to fetch artwork and who sings in each song.
- **MusicBrainz**, **Wikidata** and **iTunes' search**, to find the genres of your artists. Deezer and iTunes also give the release year
  of your songs, for the musical age.
- **GitHub**, to check for updates.

## License

[MIT](LICENSE) © 2026 Marco. Sonar is an independent project and is not affiliated with Spotify, Last.fm or ListenBrainz.
