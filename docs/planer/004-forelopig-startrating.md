# Plan 004: Foreløpig startrating for nye botter

**Status:** Committet 17.11.2026
**Dato:** 16. november 2026
**Gjelder:** turneringsberegningen og visning av rating (`TournamentView.tsx`, `labTournamentBots.ts`, `brainInspection.ts`, Treningsbotter, botsiden, Dybde)

## Problem

En ny bot som ikke har spilt ratingpartier, står som «Ikke målt». I turneringen må den likevel ha en rating å starte fra. I dag skjer dette:

- Botter uten noen rating starter på **100**, samme som barnebottene. For en trent bot er det altfor lavt, og ratingen bruker mange partier på å klatre opp.
- Nye botter fra treningslaben får en **tilfeldig verdi rundt 300** når de legges inn. Den er ikke begrunnet i noe, og det bryter regelen om at vi ikke setter vilkårlige ratinger.

## Mål

Nye botter starter fra en **realistisk, begrunnet foreløpig rating** som bygger på de bottene som allerede er målt. Den holdes tydelig adskilt fra målt rating.

## Regel for foreløpig startrating

Gjelder bare botter som har **0 ratingpartier** i brettformatet. Har botten spilt ett eller flere ratingpartier, fortsetter den fra ratingen de partiene ga.

1. **Gjennomsnittlig økning per versjon** regnes ut fra de målte D0-bottene (minst 10 ratingpartier) i samme brettformat. Det er en rett linje gjennom ratingen deres mot versjonsnummer. Med dagens tall: fra omtrent 100 til 353 over omtrent 20 versjoner, altså **omtrent 12 poeng per versjon**. Er færre enn 3 botter målt, brukes 12.
2. **D0-bot som har slått en tidligere versjon** (for eksempel M24 som slo M23): foreløpig start = ratingen til den den slo + gjennomsnittlig økning. Har heller ikke den en rating, går regelen et steg lenger tilbake i rekken.
3. **D1-versjon** (for eksempel M21-D1): foreløpig start = D0-versjonens rating + den gjennomsnittlige D-gevinsten fra Dybde-tabellen (målte par med minst 10 partier begge to). Finnes ingen målte par ennå, brukes D0-versjonens rating.
4. **Ingen grunnlag** (for eksempel 6×6 og 8×8 der ingen er målt): 100, som i dag.
5. **Barnebottene** står alltid fast på 100.

## Forutsetning: 60 % som krav for ny bot

- Den gjennomsnittlige økningen per versjon bygger på botter som er trent med kravet **60 % seire**. Endres kravet, endres også hvor mye sterkere hver ny versjon blir, og vi har ingen tall for hvor mye.
- **60 % er standard** i Treningslab. Endres kravet, vises en gul advarsel om at startestimatet blir mindre treffsikkert, med en knapp «Tilbake til 60 %». (Lagt inn i Treningslab sammen med plan 003.)
- Estimatet er vårt beste anslag og blir korrigert så snart botten spiller ratingpartier.

## Visning

- Treningsbotter, botsiden og Dybde: «Ikke målt» som i dag, med en liten linje under, for eksempel **«start ≈ 365 (foreløpig)»**.
- Turneringstabellen: kolonnen «Tildelt rating» viser **≈ 365** med merket «foreløpig» for disse bottene.
- Botsiden forklarer hvordan tallet er regnet ut, for eksempel «M23 (353) + 12 per versjon».
- Etter første turnering med lagring har botten ekte ratingpartier og følger reglene fra før: synlig rating fra 10 partier, med fargene oransje, gul og grønn.

## Lagring

- Den foreløpige startverdien **lagres ikke som rating**. Den regnes ut på nytt hver gang, slik at den alltid bygger på de siste målingene.
- Den tilfeldige verdien rundt 300 som nye botter får fra treningslaben, brukes ikke lenger som rating når botten har 0 ratingpartier.
- Den foreløpige verdien **eksporteres aldri** til AvaChess. Eksporten krever fortsatt minst 10 ratingpartier.

## Det som ikke endres

- Elo-formelen, K-faktoren, at barnebottene står fast på 100, og at bottene er fryst.
- Grensen på 10 partier før en rating vises, og fargene.

## Dokumentasjon

README kapittel 3 («Foreløpig og bekreftet rating») får regelen over.

## Slik bygges og kontrolleres det

1. Haiku-agent får et presist oppdrag basert på denne planen.
2. Typesjekk.
3. Kontroll med dagens data:
   - Gjennomsnittlig økning per versjon vises og er omtrent 12.
   - En ny bot uten partier får start = forrige versjons rating + økningen.
   - En D1-versjon uten partier får start = D0-versjonens rating (+ D-gevinst når den finnes).
   - En prøveturnering med kopi av dataene og Firestore stengt bruker de foreløpige verdiene som start, og etter lagring har bottene ekte ratingpartier.
4. Jeg viser deg resultatet på localhost:3100.
5. Commit etter ditt ja.
