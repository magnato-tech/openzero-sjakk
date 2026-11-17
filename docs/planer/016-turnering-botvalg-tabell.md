# Plan 016: Tabell med sortering og filter for valg av botter i Turnering

**Status:** Godkjent og bygget 17.11.2026, prøvd i nettleseren (antall, filter, Topp N, Jevnt utvalg, Velg/Fjern alle viste, 32-tak og minst 2). Venter på ja til commit. Ikke prøvd: sortering på alle kolonner og at valget huskes etter ny lasting
**Dato:** 17. november 2026
**Gjelder:** «2. Deltakere» i `TournamentView.tsx`. En liten hjelpefunksjon for tagger flyttes til `labTournamentBots.ts` (den finnes i dag lokalt i `LabBotsManagerView.tsx`). Resten av Turnering endres ikke.

## Problem

Deltakerne vises som en sky av over 90 små knapper (M0-D1, M0-D0, 6M0-D0 og så videre). Det er vanskelig å se hvilke som er valgt, hva slags botter som er med, og å sette sammen et utvalg som representerer feltet (en blanding av svake og sterke, av 5M, 6M og 8M).

## Løsning

### 1. Tabell i stedet for knappesky

En tabell med én rad per bot, med fast overskrift og egen rulling (omtrent 15 rader synlig):

| Kolonne | Innhold |
|---|---|
| ✓ | Avkrysning for å velge boten. Rad kan også klikkes |
| Bot | Navn og merkelapper for hjerne (5M, 6M, 8M, Mine) og dybde (D0, D1) |
| Rating | Rating på valgt brett, eller «ikke målt» |
| Partier | Antall partier boten har spilt på valgt brett |
| Adam-steg | Treningssteg |
| Merknad | For eksempel «spiller 8×8 utvidet» eller hvorfor den ikke kan spille på dette brettet |

- Botter som ikke kan spille valgt brett er grå og kan ikke velges. Standard er at de **skjules** (valget «Vis også botter som ikke kan spille dette brettet» er av), så tabellen bare viser det som kan brukes.
- Mine botter (barnebottene) har egen merkelapp og lilla markering, som i dag.

### 2. Sortering

Klikk på en kolonneoverskrift for å sortere (og igjen for å snu): Rating, Partier, Adam-steg, Navn/generasjon, og Valgt. Standard er rating, høyest først, med umålte nederst.

### 3. Filter med tagger

En linje over tabellen, i samme stil som i Treningsbotter (plan 011):
- **Hjerne:** 5M · 6M · 8M · Mine (barnebotter)
- **Dybde:** D0 · D1
- **Status:** Valgt · Ikke valgt (to knapper som viser henholdsvis bare de valgte eller bare de som ikke er valgt)
- **Søk:** et felt for navn (for eksempel «6M2»)
- Antallet står på hver knapp, regnet blant botter som kan spille valgt brett. Samme gruppe er «eller», ulike grupper er «og», ingen valgt i en gruppe er ingen filtrering. «Vis alle» nullstiller.
- Filteret er bare et utsnitt: det endrer ikke hvem som er valgt.
- Valget av filter huskes til neste gang.

### 4. Utvalg på en gang

Knapper som virker på **botene som vises** (etter filter):
- **Velg alle viste** og **Fjern alle viste** (stopper ved 32, og minst 2 må være igjen).
- **Topp N** (N settes i et lite tallfelt, standard 8): velger de N høyest rangerte av de viste.
- **Jevnt utvalg N**: velger N botter spredt jevnt over ratingen blant de viste (fra svakeste til sterkeste), slik at feltet representerer hele spennet. Umålte regnes som svakest.
- De eksisterende hurtigvalgene (16 botter M0–M22, Topp 16, 8 botter, Topp 8) beholdes under «Hurtigvalg».

### 5. Oversikt over utvalget

En linje over tabellen som alltid viser hva som er valgt, uansett filter:
- «10 / 32 valgt: 4 × 5M · 3 × 6M · 3 × 8M · 9 × D0 · 1 × D1 · rating 47–264»
- Advarsler, i gult: færre enn 2 botter, ingen svake botter i feltet, alle har samme tagg (for eksempel bare 8M), og antall partier (for eksempel «45 partier én gang, 90 med hvit og svart»).

## Det som ikke endres

- Hvem som kan spille hvilket brett, og regler for rating og K-faktor.
- Turneringsløpet, resultater, tabell og «Se partiene».
- Lagrede botter og ratinger.
- Valgte botter huskes og lastes som i dag (samme lagring).
- Øvrige deler av «Konfigurer turneringen» (brett, møter, antall turneringer, visning).

## Slik bygges og kontrolleres det

1. Haiku-agent får et presist oppdrag basert på denne planen.
2. Typesjekk og bygg.
3. Kontroll i nettleseren uten å spille noe og uten å skrive i databasen:
   - Tabellen viser botter som kan spille valgt brett, med riktig rating og partier per brett (5×5, 6×6, 8×8).
   - Sortering, filter, søk og antall på knappene stemmer.
   - «Velg alle viste», «Topp N» og «Jevnt utvalg N» velger riktig antall, aldri mer enn 32 og aldri færre enn 2 igjen.
   - Oversiktslinjen og advarslene stemmer med utvalget.
   - Valgene huskes etter at siden er lastet på nytt.
   - Å velge «Start» med et utvalg fungerer som før (kontrolleres bare til første fremdriftslinje).
4. Jeg viser deg siden på localhost:3100.
5. Commit og push etter ditt ja.

## Spørsmål

- Skal botter som ikke kan spille valgt brett skjules som standard (anbefalt), eller vises grået?
- Er «Jevnt utvalg N» det du mener med et representativt utvalg, eller vil du ha noe annet (for eksempel like mange av hver hjernetype)?
