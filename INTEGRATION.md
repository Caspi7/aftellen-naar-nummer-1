# Integration Guide — Aftellen naar #1

This document serves as a direct briefing for an AI coding assistant to integrate the countdown feature from **[Caspi7/aftellen-naar-nummer-1](https://github.com/Caspi7/aftellen-naar-nummer-1)** into an existing website.

- **Live standalone site:** <https://aftellen-naar-nummer-1.vercel.app>
- **Repository:** <https://github.com/Caspi7/aftellen-naar-nummer-1>
- **Public Spotify playlist (reversed countdown):** <https://open.spotify.com/playlist/641Z9uwNlSj7y85AS0sSiw>
- **Public Spotify playlist (original ranking):** <https://open.spotify.com/playlist/54kcizIWcDD8Fz5q3rTwys>
- **Target timestamp:** `2026-12-31T23:00:00Z` (**January 1, 2027 · 00:00:00 `Europe/Amsterdam`**)
- **Dataset:** **2,181** tracks (`6 d 09:55:30` / `153h 55m 30s`), verified 1-for-1 between *Aftellen* and reversed *Uitslag*, including **2,181 / 2,181** Spotify track IDs.

---

## Ready-to-Use AI Prompt

> Use <https://github.com/Caspi7/aftellen-naar-nummer-1/blob/main/INTEGRATION.md> to add a live **Countdown to #1** section or route (e.g. `/countdown` or `/aftellen`) to my website. Reuse `dist/countdown.js` (or port its functions 1-for-1 to TypeScript) and `dist/tracks.json`. Default to the **Now playing** mode (`pickNowPlayingTrack`, including live elapsed time mid-track) with a toggle to **Next start** (`pickStartTrack`, counting down to the next track that fits completely before midnight). Match my website's existing design system and display the direct Spotify track embed without black corner wedges (`border-radius: 12px` on the card background).

---

## 3 Integration Options

### Option A — Direct Link (Lowest Effort)
- Add a navigation link or hero button pointing to:
  - <https://aftellen-naar-nummer-1.vercel.app>
- Or show a call-to-action card on the homepage with a live countdown.
- *(Note: `vercel.json` on the standalone site currently sets `X-Frame-Options: DENY`. If you want to embed the full page inside an `<iframe>`, update that header in `vercel.json` first.)*

### Option B — Reuse Logic & Data Directly *(Recommended)*
Copy these two files from this repository into your project (e.g. `public/countdown/` or `src/lib/countdown/`):
- `dist/countdown.js` — zero-dependency universal module (UMD: works via `<script>` tag as well as `require` / Node).
- `dist/tracks.json` — compact JSON array in **reversed playback order** (`#2,181` → `#1`):
  ```json
  [
    ["Orphans", "Coldplay", 197533, "6YQlCOZnlFmqeciAh58fDE"],
    ["...", "...", 210000, "..."],
    ["Brothers In Arms", "Dire Straits", 424000, "7EmSPZ9f1AiLR9eVHNSI62"]
  ]
  ```
  Each entry is `[title, artist, durationMs, spotifyTrackId]`.

*(To stay synced automatically, fetch `https://raw.githubusercontent.com/Caspi7/aftellen-naar-nummer-1/main/dist/tracks.json` or copy the snapshot during your build step.)*

### Option C — Custom React / Next.js / Tailwind Component
Import or port the following exports from `dist/countdown.js`:

| Function / Constant | Purpose |
| --- | --- |
| `DEFAULT_TARGET_ISO` | `'2026-12-31T23:00:00Z'` (`Jan 1, 2027 00:00:00` `Europe/Amsterdam`) |
| `buildCumulative(tracks)` | Returns an array of length `tracks.length + 1` where `cumulative[k]` is the summed duration of the last `k` tracks (ranks `k` down to `1`). |
| `pickNowPlayingTrack(tracks, cumulative, nowMs, targetMs)` | **Default mode (`Now playing`)**: smallest `k` with `cumulative[k] >= remainingMs`. Returns `state` (`'before' \| 'playing' \| 'finished'`), `rank`, `position` (in the reversed playlist), `startMs`, `elapsedMs`, `trackDurationMs`, `trackRemainingMs`, `trackProgress`, `progress`, `track`. |
| `pickStartTrack(tracks, cumulative, nowMs, targetMs)` | **Alternate mode (`Next start`)**: largest `k` with `cumulative[k] <= remainingMs`. Returns `state` (`'before' \| 'active' \| 'too_late' \| 'finished'`), `rank`, `position`, `startMs`, `waitMs`, `progress`, `track`. |
| `formatDuration(ms)` | Formats as `'X d HH:MM:SS'` or `'HH:MM:SS'` |
| `formatTrackTime(ms)` | Formats as `'MM:SS'` or `'H:MM:SS'` (for live elapsed/remaining track time) |
| `getSpotifyLinks(track, playlistUrl)` | Returns `trackUrl`, `trackUri`, `embedTrackUrl`, `searchUrl`, `playlistUrl`, `embedPlaylistUrl` |
| `validateTracks(tracks)` | Checks count, positive durations, total duration, and Spotify track ID coverage |

---

## Recommended UX Details (Verified in the Standalone Site)

1. **Two modes with a pill toggle (default: Now playing):**
   - **Now playing** (`pickNowPlayingTrack`): shows the track that should be playing right now (even mid-track), with a live elapsed badge (`MM:SS`), a `0% → 100%` progress bar over the current track (`MM:SS / MM:SS`), its start time (`HH:MM:SS`), and remaining track duration.
   - **Next start** (`pickStartTrack`): shows the next track that fits completely before midnight, counting down to `startMs`. The progress bar fills from `0% → 100%` over the **previous track's duration** (`1 - waitMs / prevTrackDurationMs`) so it visibly ticks live.
2. **Both ranking and playlist position:**
   - Primary: `#1.383` (original ranking, where `#1` = *Brothers In Arms*).
   - Secondary: `#799 / 2,181` (position in the reversed countdown playlist).
3. **Spotify embed without forced login:**
   - Use `https://open.spotify.com/embed/track/<spotifyTrackId>?utm_source=generator` (all 2,181 track IDs are included in `tracks.json`).
   - Apply `border-radius: 12px` to the `iframe` and wrap it with `padding: 8px` on the card background color so Spotify's rounded corners do not leave dark corner triangles.
   - Link the **Open in Spotify** button to `https://open.spotify.com/track/<spotifyTrackId>`.
4. **Update interval:** tick every `250 ms` using `Date.now()`.
5. **Share button:** use the Web Share API (`navigator.share`) with a clipboard fallback (`navigator.clipboard.writeText`).
6. **Timezone:** format clock times with `Intl.DateTimeFormat(..., { timeZone: 'Europe/Amsterdam' })`.

---

## Design Tokens (Reference Style of the Standalone Site)

- **Background (`--paper`):** `#f7eedf` (subtle stipple + `28px` grid)
- **Card (`--card`):** `#fffaf0`
- **Ink / borders (`--ink`):** `#141a2a` (`2px solid`, zero-blur hard offset shadows)
- **Muted text (`--muted`):** `#575246`
- **Lines (`--line`):** `#d8cdb6`
- **Accent (`--accent`):** `#b18625` (antique gold) / `#87661c` (dark gold)
- **Stickers:** `#f2c75c` (butter yellow), `#2450d8` (cobalt blue)
- **Fonts:** `Bricolage Grotesque` (headings), `DM Sans` (body), `IBM Plex Mono` (labels, buttons, `tabular-nums`)

---

## Updating the Dataset (Optional)

If the Spotify playlist changes later, export a fresh CSV (e.g. via Exportify) and run in this repo:

```bash
# Dry-run
node scripts/import-spotify-csv.mjs export.csv

# Overwrite dist/tracks.json (pass --reverse when using the original Uitslag ranking)
node scripts/import-spotify-csv.mjs export.csv --write

# Verify all 6 unit tests
npm test
```

## Known Limitations

- Shuffle, repeat, and crossfade must be disabled in Spotify.
- Uses the visitor's device clock; buffering or ads may introduce a few seconds of drift.
- Spotify embeds without login in a browser play a 30-second preview; the Spotify app plays the full track.
- Repository license: **Elastic License 2.0 (ELv2)** — see `LICENSE`.
