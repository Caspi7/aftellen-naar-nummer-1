# Overdracht voor Antigravity — Aftellen naar nummer 1

## Doel

Een eenvoudige Nederlandstalige website toont live bij welk nummer van de Spotify-stemuitslag je moet starten, zodat nummer 1 op 1 januari 2027 om 00:00 uur Nederlandse tijd afgelopen is. De lijst wordt in omgekeerde rangorde afgespeeld.

## Huidige versie

- Website https://spotify-jaarwisseling-aftellen.funnypig512.chatgpt.site
- Spotify-afspeellijst in omgekeerde volgorde https://open.spotify.com/playlist/641Z9uwNlSj7y85AS0sSiw
- Oorspronkelijke lijst https://open.spotify.com/playlist/54kcizIWcDD8Fz5q3rTwys
- 2.181 nummers. De omgekeerde lijst begint met Orphans en eindigt met Brothers In Arms van Dire Straits.
- De omgekeerde volgorde is na aanmaken volledig vergeleken met de oorspronkelijke lijst.
- De website is statisch en gebruikt een momentopname van de Spotify-speelduren. Wijzigingen in Spotify worden nog niet automatisch opgehaald.

## Bestanden

- `dist/index.html` bevat de volledige interface, CSS en JavaScript.
- `dist/tracks.json` bevat in afspeelvolgorde per nummer een array met titel, artiest en speelduur in milliseconden.

## Lokaal starten

Open deze map in Antigravity en voer in de terminal uit

```bash
python3 -m http.server 8000 --directory dist
```

Open http://localhost:8000. Op Windows kan `py -m http.server 8000 --directory dist` werken. Er zijn geen npm-pakketten nodig. Gebruik een HTTP-server omdat de pagina tracks.json via fetch laadt.

## Berekening

Het doel is `2026-12-31T23:00:00Z`, gelijk aan 1 januari 2027 00:00 in Europe/Amsterdam. De browser leest de huidige tijd met Date.now(). Vanaf het einde van tracks.json worden de speelduurwaarden opgeteld, zodat cumulative[k] de duur van rang k tot en met rang 1 is.

De pagina kiest de grootste k waarvoor cumulative[k] binnen de resterende tijd past. De exacte starttijd is target minus cumulative[k]. De positie in de omgekeerde lijst is 2181 - k + 1. De gebruiker wacht zo nodig tot de starttijd en speelt vanaf die positie door. De pagina werkt elke 250 ms bij. De weergegeven tijd is Nederlandse tijd.

## Gedrag en beperkingen

- Shuffle, herhalen en crossfade moeten uit staan.
- Buffering, reclame en Spotify-overgangen kunnen de eindtijd beïnvloeden.
- De lijst is een momentopname. Wijzigingen aan de Spotify-lijst vereisen een nieuwe export van tracks.json.
- Na het doelmoment toont de pagina dat de jaarwisseling is bereikt.
- De website gebruikt de klok van het apparaat. Een onjuiste apparaatklok geeft een onjuiste aanbeveling.
- De live website is privé gepubliceerd via ChatGPT Sites. Deze overdracht bevat geen toegangstokens of hostingcredentials. Voor bestaande hosting is toegang tot het bijbehorende Site-project nodig. Zelfstandig hosten kan met de inhoud van dist op een statische webhost.

## Controle

1. Controleer dat tracks.json 2181 entries bevat en alle duren positief zijn.
2. Controleer dat de eerste entry Orphans is en de laatste Brothers In Arms - Remastered 1996.
3. Controleer op een bekend moment dat de som vanaf het gekozen rangnummer plus de starttijd gelijk is aan het doelmoment.
4. Controleer de mobiele weergave, de Spotify-link en het kopiëren van de starttijd.
5. Controleer het gedrag voor en na het doelmoment en wanneer tracks.json ontbreekt.

## Mogelijke vervolgstappen

- Een gecontroleerde export toevoegen om een gewijzigde Spotify-lijst opnieuw in te lezen.
- Een test voor de berekeningsfunctie en een instelbare doeldatum toevoegen.
- Een link naar het geselecteerde nummer toevoegen als track-URI's aan de dataset worden toegevoegd.

Bewaar bij wijzigingen de eenvoudige mobiele interface en de Nederlandse tijdzone. Publiceer pas na controle van de berekening en de gewenste hostingomgeving.
