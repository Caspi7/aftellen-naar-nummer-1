# Aftellen naar #1 (v1.1.0)

Een eenvoudige Nederlandstalige website die live laat zien bij welk nummer van de omgekeerde Spotify-afspeellijst je moet starten, zodat nummer **1** (*Brothers In Arms – Remastered 1996* van Dire Straits) precies op **1 januari 2027 om 00:00 uur Nederlandse tijd** afloopt.

Ontworpen in een warme, tactiele cassette/mixtape-stijl geïnspireerd op [vote.jortvd.nl](https://vote.jortvd.nl/).

## Functies

- Live aftellen naar `2026-12-31T23:00:00Z` (**1 jan 2027 · 00:00:00 `Europe/Amsterdam`**), elke 250 ms bijgewerkt.
- Toont het exact aanbevolen **rangnummer**, **titel**, **artiest**, **starttijd** en **positie in de Spotify-lijst**.
- **Ingebouwde Spotify-embed**:
  - Toont automatisch de **directe track-speler** zodra `dist/tracks.json` Spotify track-ID's (4e element) bevat.
  - Valt anders terug op de **afspeellijst-embed** + directe zoeklink (*Zoek nummer in Spotify*) op elk apparaat.
- Een-klik **Kopieer starttijd** en nette afhandeling voor `before`, `active`, `too_late`, `finished` en laadfouten.
- Geïsoleerde rekenmodule (`dist/countdown.js`) met geautomatiseerde unit-tests (`node --test`).

## Belangrijk over de Spotify-afspeellijst

- Omgekeerde afspeellijst: <https://open.spotify.com/playlist/641Z9uwNlSj7y85AS0sSiw>
- De lijst telt **2.181 nummers** (`Orphans` → `Brothers In Arms – Remastered 1996`, totale duur **153u 55m 29s**).
- **Status Spotify-lijsten:** openbaar. Alle **2.181 / 2.181** nummers bevatten een geverifieerd Spotify track-ID (geëxporteerd via Exportify, 1-op-1 vergeleken tussen `Aftellen` en omgekeerde `Uitslag`) voor directe track-links en directe track-embeds op elk apparaat.
- Privé deel-tokens (`?pt=...`) worden bewust **niet** in deze publieke repository opgeslagen.

## Lokaal starten

Geen npm-pakketten nodig:

```bash
py -m http.server 8000 --directory dist
# of op macOS/Linux:
python3 -m http.server 8000 --directory dist
```

Open daarna <http://localhost:8000>. (Gebruik altijd een HTTP-server omdat `tracks.json` via `fetch` wordt geladen.)

## Tests uitvoeren

```bash
npm test
# of direct:
node --test tests/countdown.test.mjs
```

## Tracks / Spotify track-ID's bijwerken

Wil je directe track-links en directe track-embeds voor elk nummer? Exporteer de Spotify-afspeellijst als CSV (bijv. via Exportify met kolommen `Track URI`, `Track Name`, `Artist Name(s)`, `Duration (ms)`) en draai:

```bash
# Dry-run controle
node scripts/import-spotify-csv.mjs pad/naar/export.csv --reverse

# Schrijf bijgewerkte dist/tracks.json (inclusief Spotify track-ID's)
node scripts/import-spotify-csv.mjs pad/naar/export.csv --reverse --write
```

## Integratie met `vote.jortvd.nl`

Zie [INTEGRATION_FOR_JORT.md](INTEGRATION_FOR_JORT.md) voor een kant-en-klare integratiegids en AI-prompt om de aftelfunctie, `dist/countdown.js` en `dist/tracks.json` (2.181 nummers met Spotify track-ID's) direct in `vote.jortvd.nl` op te nemen.

## Beperkingen

- Zet **shuffle, herhalen en crossfade uit** in Spotify.
- Buffering, reclame en overgangen kunnen de eindtijd licht beïnvloeden.
- De website gebruikt de **klok van het apparaat**; een afwijkende klok geeft een afwijkende starttijd.
- `dist/tracks.json` is een momentopname van de speelduren.

## Licentie

Zie [LICENSE](LICENSE) (Elastic License 2.0 / ELv2).
