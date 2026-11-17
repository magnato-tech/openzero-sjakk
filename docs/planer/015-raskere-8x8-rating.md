# Plan 015: Raskere rating på 8×8

**Status:** Droppet 17.11.2026. Erstattet av plan 017 (ratingløp). Bygges ikke
**Dato:** 17. november 2026
**Gjelder:** `computeBotFormatKFactor` i `labTournamentBots.ts`, `TournamentView.tsx` (regning av turneringsrating og lagring av serie). Ingen andre sider.

## Problem

De beste 8×8-bottene står på omtrent 250–280 i rating, mens 6×6 ligger på 490–730 og 5×5 opp mot 830. De fleste 8×8-botter har bare spilt omtrent 70 partier i formatet.

Ratingen er vanlig Elo. Hver bot starter på omtrent 100, og hvert parti flytter ratingen med en K-faktor som blir mindre jo flere partier boten har spilt i formatet:

| Partier i formatet | K i dag |
|---|---|
| 0–29 | 20 |
| 30–89 | 14 |
| 90–179 | 10 |
| 180+ | 8 |

Barnebottene står fast på 100 og er ankeret. Når K er lav, stiger ratingen sakte, selv for en bot som vinner nesten alt. Skalaen på 8×8 er derfor trang til den har fått mange partier. Rekkefølgen mellom botene er trolig riktig, men avstandene er for små.

## Løsning

### 1. Raskere K på 8×8 de første partiene

K-faktoren får en egen trapp for 8×8. 5×5 og 6×6 beholder dagens trapp.

| Partier i 8×8 | K på 8×8 (ny) | K i dag |
|---|---|---|
| 0–59 | 40 | 20 |
| 60–119 | 28 | 14 |
| 120–199 | 20 | 10 |
| 200–299 | 14 | 8 |
| 300+ | 10 | 8 |

Dette gjelder bare partier som spilles etter at endringen er inne. Ingen eksisterende rating regnes om bakover.

### 2. Valg «Kalibrering» i Turnering

Siden bottene som allerede har spilt 70 partier står på K=14 eller lavere, hjelper ikke trappen dem raskt nok. Derfor får Turnering et valg:

- En avkrysning «Kalibrering (rask rating)» ved siden av turneringsoppsettet. Den er **av** som standard.
- Når den er på, regner turneringen med **K = 40 for alle botene i denne turneringen**, uansett hvor mange partier de har spilt. Botene er fortsatt frosne og lærer ikke.
- Ratingen lagres som vanlig når turneringen er ferdig. Under valget står en tekst: «Kalibrering flytter ratingene raskt. Bruk den på et bredt felt med både sterke og svake botter».
- Valget finnes for alle brett, men teksten foreslår det bare for 8×8.
- I tabellen vises «K=40 (kalibrering)» i K-kolonnen.

Slik kan du kalibrere 8×8 ved å kjøre én eller to turneringer med et bredt felt (for eksempel de fem beste 6M-bottene, de fem beste 8M-bottene, M35, M30 og barnebottene) med kalibrering på.

## Det som ikke endres

- Eloregnemåten (forventet score, 400-skala, barnebottene fast på 100).
- 5×5- og 6×6-ratinger og K-faktorer.
- Lagrede ratinger. Ingenting regnes om, og ingen bot endres før du selv kjører en turnering.
- Duell (endrer aldri rating).

## Slik bygges og kontrolleres det

1. Haiku-agent får et presist oppdrag basert på denne planen.
2. Typesjekk og bygg.
3. Kontroll uten å endre ratinger i databasen:
   - En enhetstest av K-faktoren: riktig K per brett og antall partier, og at 5×5 og 6×6 er uendret.
   - En simulering utenfor appen med et felt av botter med kjent styrke (for eksempel én bot som vinner 90 % mot en svak bot): hvor mange partier skal til for å nå en rimelig rating med dagens K, med den nye trappen og med kalibrering. Tallene står i rapporten.
   - Nettleser (med Firestore sperret og sikkerhetskopi): avkrysningen vises, K=40 vises i tabellen når den er på, og er av som standard. Turneringsresultater i testen gjenopprettes etterpå uten å røre botene du trener selv.
4. Jeg viser deg resultatet på localhost:3100.
5. Commit og push etter ditt ja.

## Spørsmål

- Er trappen (40 → 28 → 20 → 14 → 10) greit, eller vil du ha andre tall?
- Skal kalibrering være av som standard (anbefalt, så ratinger ikke flytter seg uten at du ber om det)?
