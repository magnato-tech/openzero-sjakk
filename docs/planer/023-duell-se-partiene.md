# Plan 023: «Se partiene» på sjakkbrett i Duell (bot mot bot), med fullskjerm

**Status:** Utkast 17.11.2026, venter på godkjenning
**Dato:** 17. november 2026
**Gjelder:** `DuelView.tsx` («Bot mot bot»), felles brettkomponent, `liveGameStep.ts` (5×5-steg). Duellen endrer fortsatt ingen rating og lagrer ingenting.

## Problem

I «Bot mot bot» kjøres partiene i bakgrunnen, og du ser bare resultatet. Du vil kunne **se partiene spilles på et ekte sjakkbrett**, som i Turnering («Se partiene»), som et tilvalg.

## Løsning

### 1. Nytt valg «Visning»

Under konfigurasjonen (etter «Antall partier» og «Partilengde») kommer et valg:

| Valg | Betyr |
|---|---|
| **Bare resultat (raskt)** (standard) | Som i dag |
| **Se partiene** | Brettet vises og partiene spilles ett og ett, trekk for trekk |

Velges «Se partiene», dukker det opp to ekstra valg:
- **Fart:** Rolig (1,2 s per trekk) · Normal (0,5 s) · Lynrask (0,15 s) · Maks fart (ingen pause, bare tegning).
- **Hvor mange partier skal vises:** «De første N» (standard 3, tallfelt) eller «Alle». Resten av partiene kjøres raskt i bakgrunnen, slik at en duell på 100 partier ikke tar en time å se på.

### 2. Brettet

- Et sjakkbrett med riktige brikker for valgt brett (5×5, 6×6 eller 8×8), lys og mørk rute, brettetiketter (a–h og 1–8), og **siste trekk markert**.
- **Botnavnene står tydelig på hver sin side av brettet**, så du alltid ser hvem som er hvem:
  - **Svart bot øverst** og **hvit bot nederst** (slik brettet vender mot deg), hver i en egen stor navnelinje med: en liten rund brikkeikon i fargen (hvit eller svart), **fullt navn** (for eksempel «5M36-D0»), merket **A** eller **B** (hvilken av de to du valgte), hjernetype (5M, 6M, 8M) og dybde (D0/D1).
  - Boten som har trekket **lyser opp** (ramme og «Trekker …»), og den andre er dempet.
  - A og B bytter farge mellom partiene (halvparten av partiene hver). Navnelinjene følger fargen, så navnene flytter seg til riktig side ved hvert nytt parti. A har alltid sin faste farge på merket (A: gul, B: blå), uavhengig av om den spiller hvit eller svart.
  - Under brettet står stillingen i duellen så langt: «A 12 – 9 B (4 remis)».
  - Navnene vises i full størrelse og avkortes aldri uten mus-hjelp (tooltip med fullt navn).
- Under brettet: «Halvtrekk 37 / 200» og hvem som har trekket.
- Trekklisten (a2a3, e7e5 …) ruller ved siden av og følger partiet.
- Når et parti er ferdig vises resultatet («1-0 · sjakk matt», «½-½ · tre gjentakelser») i et par sekunder før neste parti starter. Fart «Maks» hopper over pausen.
- **Pause / Fortsett**, **Neste parti** (hopper til neste, uavgjort hvis det ikke er ferdig regnes ikke med: partiet spilles ferdig raskt og telles) og **Stopp** (som i dag).
- Vises ved siden av «Resultat»-boksen, så tabellen fylles på som i dag etter hvert parti.

### 2b. Fullskjerm (lagt til 17.11.2026)

- En knapp **«Fullskjerm»** (⛶) i hjørnet av brettet gjør brettet **så stort som mulig på hele skjermen**. Nettleserens fullskjermmodus brukes (`Fullscreen API`), med en fullskjermsvisning inne i siden som reserve hvis nettleseren ikke tillater det.
- I fullskjerm vises: brettet stort og sentrert, botnavn (A/B, farge, hjernetype og dybde) i store navnelinjer over og under brettet, siste trekk markert, trekklisten som en smal kolonne ved siden av (skjules på smale skjermer), partinummer og stilling (seire for A og B) i en liten linje, og en kontrollrad nederst med **Pause/Fortsett, Neste parti, Fart** og **Avslutt fullskjerm**.
- **Esc** eller «Avslutt fullskjerm» går tilbake. Partiene fortsetter uforstyrret underveis, og Stopp finnes også i fullskjerm.
- Fullskjermsvisningen i appen (`FullscreenBoardView.tsx`, brukes i dag andre steder) gjenbrukes der den passer, ellers lages en enkel variant som tegner samme brettkomponent større.
- Fullskjerm kan slås på før eller mens partiene spilles. Når en duell er ferdig, avsluttes fullskjerm av seg selv og resultatet vises som vanlig.

### 3. Hvilke botter og brett

- Alle kombinasjoner Duell allerede støtter: 5M, 6M og 8M på de brettene de kan spille, med D0 og D1.
- **D1-partier** på 8×8 er tregere (opptil ett minutt per parti). Det står en liten merknad ved valget når en D1-bot er med. Fart «Maks» gjør tegningen rask, men selve tenkingen tar den tiden den tar.

### 4. Deling av kode

- Brettet fra Turnering («Se partiene») trekkes ut til en felles komponent som både Turnering og Duell bruker. Turnering skal se ut og oppføre seg akkurat som før.
- Trekk for trekk bruker eksisterende trinnfunksjoner (`liveStep6x6`, `liveStep8x8`, som allerede støtter 842-hjerner og D1). 5×5 får en tilsvarende `liveStep5x5` ut fra logikken som ligger i Turnering i dag.

### 5. Det som ikke endres

- Regler for hvem som kan spille hva, dybde-logikk, og resultater (poeng, remis, partilengder).
- «Bare resultat (raskt)»: nøyaktig som i dag.
- «Meg mot bot» (har eget brett fra før).

## Slik bygges og kontrolleres det

1. Haiku-agent får et presist oppdrag.
2. Typesjekk og bygg.
3. Kontroll i nettleseren (ingen lagring): «Se partiene» på 5×5, 6×6 og 8×8 viser brett og trekk, farten virker, pause og Stopp virker, de første N partiene vises og resten går raskt, tabellen telles riktig, og «Bare resultat» er uendret.
4. Jeg viser deg resultatet på samme adresse som du bruker.
5. Commit og push etter ditt ja.

## Spørsmål

- Er «De første 3» riktig standard for hvor mange partier som vises, eller vil du ha «Alle»?
