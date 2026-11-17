# Plan 027: Standard sjakkbrett og fullskjerm som virker i Duell

**Status:** Utkast 17.11.2026, venter på godkjenning
**Dato:** 17. november 2026
**Gjelder:** `DuelLiveBoard.tsx` (brettet i «Se partiene»), `Chessboard.tsx` og `Board5x5.tsx` (brukes uendret), nytt 6×6-brett i samme stil. Ingen endring i duellen, partiene eller resultatene.

## Problem

1. **Fullskjerm virker ikke i Duell.** Jeg prøvde: et klikk på «Fullskjerm» gjør ingenting (ingen fullskjerm og ingen overlay). Årsaken er trolig at brettpanelet ligger inne i en forelder som hindrer at «fast posisjon» dekker hele skjermen, og at nettleserens fullskjerm-API ikke gir noe synlig resultat i alle miljøer. Det finnes ingen god reserve.
2. **Brettet er ikke standardbrettet.** Duell tegner et enkelt rutenett med tekstbrikker (ChessBoardGrid). Du vil ha samme brett som på Sjakkbrett.

## Løsning

### 1. Standardbrett

Duell bruker de samme brettene som resten av appen:

| Brett | Komponent | Merknad |
|---|---|---|
| 8×8 | `Chessboard.tsx` (brettet på «Sjakkbrett» og i «Meg mot bot») | Samme utseende, SVG-brikker og animert flytting. Bare visning, ingen klikk |
| 5×5 | `Board5x5.tsx` (brettet i «Meg mot bot») | Samme utseende. Bare visning |
| 6×6 | Nytt `Board6x6` i samme stil (samme farger, brikker og siste-trekk-markering) | Finnes ikke fra før, siden 6×6 ikke har et eget spillbrett |

- Brettet følger dagens oppsett: svart bot øverst, hvit bot nederst, siste trekk markert.
- Navnelinjene (A/B, farge, hjernetype, dybde), stillingen og trekklisten rundt brettet er uendret.
- Turnering («Se partiene» der) beholder sitt nåværende brett. Denne planen gjelder bare Duell.

### 2. Fullskjerm som virker

- «Fullskjerm» åpner brettet i et **eget lag over hele siden** (tegnet direkte på `<body>`, ikke inne i siden), så ingen forelder kan avgrense det. Det virker i alle nettlesere og i vinduet i appen.
- I tillegg forsøker vi nettleserens egen fullskjerm på samme sted. Går det, dekkes hele skjermen. Går det ikke, står laget fortsatt over hele siden.
- Innhold i fullskjerm: brettet stort og sentrert, navnelinjene over og under, trekkliste (smal kolonne, skjult på smale skjermer), og en kontrollrad (Pause/Fortsett, Neste parti, Fart, Stopp, **Avslutt fullskjerm**).
- **Esc** og «Avslutt fullskjerm» går tilbake. Partiene fortsetter uforstyrret. Fullskjerm avsluttes av seg selv når duellen er ferdig.
- Fullskjerm kan slås på både før og mens partiene spilles.

### 3. Det som ikke endres

- Selve duellen, trekkvalg, resultater og tabeller.
- «Bare resultat (raskt)».
- Navnelinjer, stilling og kontroller.
- Sjakkbrett-siden, «Meg mot bot» og Turnering.

## Slik bygges og kontrolleres det

1. Haiku-agent får et presist oppdrag.
2. Typesjekk og bygg.
3. Kontroll i nettleseren på `localhost:3001`: Duell på 5×5, 6×6 og 8×8 viser standardbrett med brikker som beveger seg og siste trekk markert. Fullskjerm åpner et lag over hele siden med brett, navn og kontroller, Esc og «Avslutt fullskjerm» går tilbake, og brettet fortsetter å oppdatere seg i fullskjerm.
4. Jeg viser deg resultatet på samme adresse som du bruker.
5. Commit og push etter ditt ja.

## Spørsmål

- Er det greit at Turnering beholder sitt gamle brett i denne omgangen, slik planen sier?
