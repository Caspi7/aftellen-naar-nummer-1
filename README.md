# Aftellen naar #1 (`v1.2.8`)

A lightweight static web app that shows live which song in the **Ultimate List Libanon** Spotify playlist should be playing or started so that track **#1** (*Brothers In Arms* by Dire Straits) finishes precisely at **00:00:00 on January 1, 2027 (`Europe/Amsterdam`)**.

> **Note:** The web app UI (`dist/index.html`) is in Dutch for its target audience. All repository documentation and metadata are in English.

Designed in a warm, tactile cassette/mixtape aesthetic inspired by [vote.jortvd.nl](https://vote.jortvd.nl/).

## Features

- Live countdown to `2026-12-31T23:00:00Z` (**Jan 1, 2027 · 00:00:00 `Europe/Amsterdam`**), updated every 250 ms.
- Two view modes via a segmented pill toggle:
  - **`Nu spelend` (default)** — shows the track that should be playing *right now* (including mid-track elapsed time and live progress bar).
  - **`Volgende start`** — counts down to the next track that still fits completely before midnight, with a live progress bar filling over the previous track's duration.
- Displays both the original **ranking** (`#1`–`#2,181`) and the **countdown playlist position** (`Aftellijst #pos / 2,181`).
- **Embedded Spotify track player** (no forced login required) for all **2,181 / 2,181** tracks using verified Spotify track IDs, with a direct link to open the track in Spotify.
- One-click **Share** button (`Deel dit moment`) using the Web Share API with clipboard fallback.
- Clean handling for `before`, `playing`, `active`, `too_late`, `finished`, and fetch error states.
- Zero-dependency calculation module (`dist/countdown.js`) covered by automated unit tests (`node --test`).

## Spotify Playlist

- **Ultimate List Libanon (Aftellen / reversed):** <https://open.spotify.com/playlist/641Z9uwNlSj7y85AS0sSiw>
- **Ultimate List Libanon (Uitslag / original):** <https://open.spotify.com/playlist/54kcizIWcDD8Fz5q3rTwys>
- **Tracks:** **2,181** (`Orphans` → `Brothers In Arms`), total duration **153h 55m 30s** (`6 d 09:55:30`).
- **Status:** Both playlists are public. All **2,181 / 2,181** tracks in `dist/tracks.json` include verified Spotify track IDs (cross-checked 1-for-1 between *Aftellen* and reversed *Uitslag* via Exportify).
- Private share tokens (`?pt=...`) are intentionally **not** stored in this public repository.

## Running Locally

No npm packages are required:

```bash
py -m http.server 8000 --directory dist
# or on macOS/Linux:
python3 -m http.server 8000 --directory dist
```

Then open <http://localhost:8000>. (Always serve over HTTP because `tracks.json` is loaded via `fetch`.)

## Running Tests

```bash
npm test
# or directly:
node --test tests/countdown.test.mjs
```

## Updating Tracks / Spotify Track IDs

If the Spotify playlist changes in the future, export it as a CSV (e.g. via Exportify with columns `Track URI`, `Track Name`, `Artist Name(s)`, `Duration (ms)`) and run:

```bash
# Dry-run check
node scripts/import-spotify-csv.mjs path/to/export.csv --reverse

# Overwrite dist/tracks.json (omit --reverse if exporting the already-reversed Aftellen playlist)
node scripts/import-spotify-csv.mjs path/to/export.csv --reverse --write
```

## Integrating Into Another Website

See [INTEGRATION.md](INTEGRATION.md) for a ready-to-use integration guide and AI prompt to reuse `dist/countdown.js` and `dist/tracks.json` (all 2,181 tracks with Spotify track IDs) in any existing website.

## Limitations

- Keep **shuffle, repeat, and crossfade turned off** in Spotify.
- Buffering, ads, and track transitions may shift the final timing by a few seconds.
- Calculations use the **device clock**; an inaccurate system clock yields an inaccurate start time.
- `dist/tracks.json` is a snapshot of track durations and IDs.
- Spotify embeds played in a browser without logging in play a 30-second preview; opening in the Spotify app plays the full track.

## License

See [LICENSE](LICENSE) (Elastic License 2.0 / ELv2).
