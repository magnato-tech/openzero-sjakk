# Plan 011: Tagger og filter i Treningsbotter

**Status:** Godkjent 17.11.2026, bygget og prøvd i nettleseren, venter på ditt ja til commit
**Dato:** 17. november 2026
**Gjelder:** `LabBotsManagerView.tsx` (Treningsbotter). Ingen andre sider.

## Problem

Listen i Treningsbotter har nå 70 botter, og blandingen av 5×5-, 6×6- og 8×8-botter og D0- og D1-versjoner gjør den uoversiktlig. Du vil kunne filtrere på typen bot.

## Løsning

### 1. Tagger

Hver bot får tagger som regnes ut fra det den allerede er. Ingenting lagres på botene.

| Tagg | Betyr | Regel |
|---|---|---|
| **5M** | 5×5-hjerne (botene som heter M0, M1 … M36) | hjernen er 5×5 |
| **6M** | 6×6-hjerne (6M0, 6M1 …) | `brainFormat` er 6×6 |
| **8M** | 8×8-hjerne (8M0, 8M1 …) | `brainFormat` er 8×8 |
| **D0** | ser bare sitt eget trekk | dybde 0 |
| **D1** | ser ett svar fremover | dybde 1 |

Hver bot har altså to tagger: én for hjernen (5M, 6M eller 8M) og én for dybde (D0 eller D1). 6M- og 8M-botter er alltid D0. D1 finnes bare på 5M-botter.

Navnene på botene endres ikke (M26 heter fortsatt M26). «5M» er bare taggen for dem.

### 2. Filterlinje

- En ny linje over tabellen, ved siden av «Sorter»: **Vis: 5M · 6M · 8M | D0 · D1**.
- Hver tagg er en knapp du slår av og på. Antall botter står på knappen, for eksempel «6M (12)».
- Flere knapper i samme gruppe betyr «eller»: 5M + 8M viser begge typer.
- Valg i de to gruppene kombineres med «og»: 5M + D1 viser bare D1-versjonene av 5×5-bottene.
- Ingen knapp valgt i en gruppe betyr at gruppen ikke filtrerer.
- Knappen «Vis alle» nullstiller. Over tabellen står «Viser 12 av 70 botter».
- Sorteringen fungerer som før på de botene som vises.
- Valget huskes til neste gang du åpner siden.

### 3. Tagger i tabellen

Kolonnen «D» finnes fra før. Ved siden av navnet kommer en liten merkelapp med hjernetaggen (5M, 6M, 8M). Dagens tekst «6×6-hjerne · fra M35» beholdes.

## Det som ikke endres

- Lagrede botter og data.
- Sortering, rating, detaljsiden og knappene på raden.
- Andre sider (Turnering, Duell og så videre) har sine egne lister.

## Slik bygges og kontrolleres det

1. Haiku-agent får et presist oppdrag basert på denne planen.
2. Typesjekk.
3. Kontroll i nettleseren, uten å endre noe i databasen:
   - antallene på knappene stemmer med listen
   - 5M + D1 viser bare D1-versjoner, 8M + D1 viser ingen
   - «Vis alle» nullstiller, og valget huskes etter at siden er lastet på nytt
4. Jeg viser deg siden på localhost:3100.
5. Commit og push etter ditt ja.

## Spørsmål

- Stemmer det at «M» betyr 5×5-hjerne, slik at taggen heter 5M? Jeg har lagt det inn slik.
