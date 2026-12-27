# Integratiegids voor `vote.jortvd.nl` (Aftellen naar #1)

Dit bestand is bedoeld als directe briefing voor een AI-coding-assistant om de aftelfunctie van **[Caspi7/aftellen-naar-nummer-1](https://github.com/Caspi7/aftellen-naar-nummer-1)** netjes te integreren in **[vote.jortvd.nl](https://vote.jortvd.nl/)**.

- **Live standalone site:** <https://aftellen-naar-nummer-1.vercel.app>
- **Repository:** <https://github.com/Caspi7/aftellen-naar-nummer-1>
- **Openbare Spotify-afspeellijst (aftellen, omgekeerd):** <https://open.spotify.com/playlist/641Z9uwNlSj7y85AS0sSiw>
- **Openbare Spotify-afspeellijst (uitslag, origineel):** <https://open.spotify.com/playlist/54kcizIWcDD8Fz5q3rTwys>
- **Doelmoment:** `2026-12-31T23:00:00Z` (**1 januari 2027 · 00:00:00 `Europe/Amsterdam`**)
- **Dataset:** **2.181** nummers (`6 d 09:55:30` / `153u 55m 30s`), 1-op-1 geverifieerd tussen *Aftellen* en omgekeerde *Uitslag*, inclusief **2.181 / 2.181** Spotify track-ID's.

---

## Kant-en-klare prompt voor Jort's AI

> Gebruik <https://github.com/Caspi7/aftellen-naar-nummer-1/blob/main/INTEGRATION_FOR_JORT.md> om een live **Aftellen naar #1**-sectie of route (bijv. `/aftellen`) toe te voegen aan `vote.jortvd.nl`. Hergebruik `dist/countdown.js` (of port de functies 1-op-1 naar TypeScript) en `dist/tracks.json`. Toon standaard de modus **`Nu spelend`** (inclusief live tijdstip in het nummer, ook halverwege) met een toggle naar **`Volgende start`** (aftellen tot het eerstvolgende nummer dat volledig past). Houd het bestaande `vote.jortvd.nl` mixtape/cassette-design aan en toon de directe Spotify track-embed zonder zwarte hoekjes (`border-radius: 12px` op de kaartachtergrond).

---

## 3 integratie-opties

### Optie A — Direct koppelen (minste moeite)
- Voeg een navigatielink of hero-knop **`Aftellen`** toe op `vote.jortvd.nl` die verwijst naar:
  - <https://aftellen-naar-nummer-1.vercel.app>
- Of toon een CTA-kaart op de homepage met de actuele aftelteller.
- *(Let op: `vercel.json` op de standalone site zet `X-Frame-Options: DENY`. Wil je de hele pagina in een `<iframe>` embedden, wijzig die header dan eerst in `vercel.json`.)*

### Optie B — Hergebruik logica & data in `vote.jortvd.nl` *(aanbevolen)*
Kopieer deze 2 bestanden uit deze repo naar jouw project (bijv. `public/countdown/` of `src/lib/countdown/`):
- `dist/countdown.js` — zero-dependency universele module (UMD: werkt zowel via `<script>` als `require` / Node).
- `dist/tracks.json` — compacte JSON-array in **omgekeerde afspeelvolgorde** (`#2.181` → `#1`):
  ```json
  [
    ["Orphans", "Coldplay", 197533, "6YQlCOZnlFmqeciAh58fDE"],
    ["...", "...", 210000, "..."],
    ["Brothers In Arms", "Dire Straits", 424000, "7EmSPZ9f1AiLR9eVHNSI62"]
  ]
  ```
  Elke entry is `[title, artist, durationMs, spotifyTrackId]`.

*(Wil je de data altijd up-to-date houden? Fetch `https://raw.githubusercontent.com/Caspi7/aftellen-naar-nummer-1/main/dist/tracks.json` of kopieer de snapshot mee tijdens build.)*

### Optie C — Eigen React/Next.js/Tailwind-component
Port of importeer onderstaande functies uit `dist/countdown.js`:

| Functie | Doel |
| --- | --- |
| `DEFAULT_TARGET_ISO` | `'2026-12-31T23:00:00Z'` (`1 jan 2027 00:00:00` NL-tijd) |
| `buildCumulative(tracks)` | Geeft array van lengte `tracks.length + 1`, waarbij `cumulative[k]` de som is van de laatste `k` nummers (rang `k` t/m `1`). |
| `pickNowPlayingTrack(tracks, cumulative, nowMs, targetMs)` | **Standaardmodus (`Nu spelend`)**: kleinste `k` met `cumulative[k] >= remainingMs`. Geeft o.a. `state` (`'before' \| 'playing' \| 'finished'`), `rank`, `position` (in de omgekeerde aftellijst), `startMs`, `elapsedMs`, `trackDurationMs`, `trackRemainingMs`, `trackProgress`, `progress`, `track`. |
| `pickStartTrack(tracks, cumulative, nowMs, targetMs)` | **Alternatieve modus (`Volgende start`)**: grootste `k` met `cumulative[k] <= remainingMs`. Geeft o.a. `state` (`'before' \| 'active' \| 'too_late' \| 'finished'`), `rank`, `position`, `startMs`, `waitMs`, `progress`, `track`. |
| `formatDuration(ms)` | `'X d HH:MM:SS'` of `'HH:MM:SS'` |
| `formatTrackTime(ms)` | `'MM:SS'` of `'H:MM:SS'` (voor live positie in het nummer) |
| `getSpotifyLinks(track, playlistUrl)` | Geeft `trackUrl`, `trackUri`, `embedTrackUrl`, `searchUrl`, `playlistUrl`, `embedPlaylistUrl` |
| `validateTracks(tracks)` | Controleert lengte, positieve duren, totaalduur en aantal track-ID's |

---

## Aanbevolen UX-details (beproefd in `v1.2.4`)

1. **Twee modi met pill-toggle (standaard `Nu spelend`):**
   - `Nu spelend` (`pickNowPlayingTrack`): toont het nummer dat nu zou moeten spelen, ook halverwege, met live badge `Op MM:SS`, voortgangsbalk `0% → 100%` over het huidige nummer (`MM:SS / MM:SS`), `Gestart om HH:MM:SS` en resterende tijd in het nummer.
   - `Volgende start` (`pickStartTrack`): toont het eerstvolgende nummer dat volledig past, met aftelling tot `startMs`. De voortgangsbalk vult zich van `0% → 100%` over de duur van het **vorige nummer** (`1 - waitMs / prevTrackDurationMs`), zodat de balk zichtbaar live beweegt.
2. **Rangnummer én aftellijst-positie:**
   - Groot: `#1.383` (rang in de *Uitslag*, `#1` = *Brothers In Arms*).
   - Kleiner eronder: `Aftellijst #799 / 2.181` (positie in de omgekeerde *Aftellen*-lijst).
3. **Spotify-embed zonder verplichte login:**
   - Gebruik `https://open.spotify.com/embed/track/<spotifyTrackId>?utm_source=generator` (alle 2.181 track-ID's zitten in `tracks.json`).
   - Geef de `iframe` `border-radius: 12px` en zet hem met `padding: 8px` op de kaartkleur (`#fffaf0`) zodat de afgeronde hoeken van Spotify geen zwarte driehoekjes tonen.
   - Verwijs de knop **Open nummer in Spotify** naar `https://open.spotify.com/track/<spotifyTrackId>`.
4. **Update-interval:** werk elke `250 ms` bij met `Date.now()`.
5. **Deelknop:** Web Share API (`navigator.share`) met klembord-fallback (`navigator.clipboard.writeText`).
6. **Tijdzone:** formatteer alle kloktijden met `Intl.DateTimeFormat('nl-NL', { timeZone: 'Europe/Amsterdam', ... })`.

---

## Design-tokens (afgestemd op `vote.jortvd.nl`)

- **Achtergrond (`--paper`):** `#f7eedf` (met fijne dot + `28px` raster)
- **Kaart (`--card`):** `#fffaf0`
- **Inkt / randen (`--ink`):** `#141a2a` (`2px solid`, harde offset-schaduwen zonder blur)
- **Subtekst (`--muted`):** `#575246`
- **Lijnen (`--line`):** `#d8cdb6`
- **Accent (`--accent`):** `#b18625` (antiek goud) / `#87661c` (donker goud)
- **Stickers:** `#f2c75c` (botergeel), `#2450d8` (kobaltblauw)
- **Lettertypes:** `Bricolage Grotesque` (headings), `DM Sans` (body), `IBM Plex Mono` (labels, knoppen, `tabular-nums`)

---

## Dataset bijwerken (optioneel)

Als de Spotify-lijst later wijzigt, exporteer een nieuwe CSV (bijv. via Exportify) en draai in deze repo:

```bash
# Dry-run
node scripts/import-spotify-csv.mjs export.csv

# Overschrijf dist/tracks.json (gebruik --reverse bij de originele Uitslag-lijst)
node scripts/import-spotify-csv.mjs export.csv --write

# Verifieer alle 6 unit-tests
npm test
```

## Bekende beperkingen

- Shuffle, herhalen en crossfade moeten uit staan in Spotify.
- Gebruikt de klok van het apparaat; buffering/reclame kan enkele seconden afwijking geven.
- Spotify-embeds zonder login in de browser spelen een 30s-preview; in de Spotify-app speelt het volledige nummer.
- Licentie van deze repo: **Elastic License 2.0 (ELv2)** — zie `LICENSE`.
