# Plan 022: 5×5-botter skrives alltid med «5M» foran

**Status:** Utkast 17.11.2026, venter på godkjenning
**Dato:** 17. november 2026
**Gjelder:** visningen av botnavn overalt (Duell, Turnering, Treningsbotter, Karusell, labene, detaljsider). Ingen endring i lagrede botter, id-er eller ratinger.

## Problem

5×5-botene heter «M26», «M33-Kand» og så videre, mens 6×6-botene heter «6M8» og 8×8-botene «8M20». Uten tall foran ser en 5×5-bot ut som en egen type i stedet for en av tre kategorier, og det er lett å blande dem i lister. Du vil at 5×5-botene alltid skrives med **5** foran, slik at alle tre kategoriene har samme mønster: **5M26, 6M8, 8M20**.

## Løsning

### 1. Visningsnavn, ikke lagret navn

- En felles hjelpefunksjon gir **visningsnavnet** til en bot: for 5×5-botter settes «5» foran («M26» blir «5M26», «M33-Kand» blir «5M33-Kand», «M0» blir «5M0»). 6M- og 8M-botter står som før.
- Samme funksjon rettes inn i navnetekster som nevner andre botter, for eksempel «M26 · Frossen generasjon (62% mot M25)» blir «5M26 · Frossen generasjon (62% mot 5M25)».
- Det som lagres (id-er som `lab_M26`, `mTag`, navnefeltet) **endres ikke**. Bare det som vises på skjermen.
- Barnebottene («Bobby Boff», «Mester Mia» og så videre) beholder sine navn.

### 2. Hvor det brukes

Alle steder der en 5×5-bot vises med navn:
- Duell (Meg mot bot og Bot mot bot, listene og resultatene)
- Turnering (botvalg-tabellen, standings, kampoversikt)
- Karusell (tabellen, deltakerlisten og statuskortet)
- Treningsbotter (listen og detaljsiden)
- Treningslab: utgangspunkt- og motstanderlister, meldinger og tabellen over nye botter
- Dybde, Eksport og andre sider som viser botnavn

### 3. Sortering og filter

- Den alfabetiske sorteringen i Duell bruker det nye visningsnavnet, så rekkefølgen blir 5M0, 5M1 … 5M36, 6M0 … 6M24, 8M0 … 8M20, deretter barnebottene.
- Filter og tagger (5M, 6M, 8M) er uendret.

### 4. Det som ikke endres

- Botene, vektene, id-ene og ratingene.
- Alle lagrede data. Ingenting må kjøres om eller konverteres.
- Navn som du selv har skrevet (barnebottene).

## Slik bygges og kontrolleres det

1. Haiku-agent får et presist oppdrag: hjelpefunksjonen og gjennomgang av alle steder som viser `mTag` eller botnavn (om lag 58 steder).
2. Typesjekk og bygg, og en liten test av hjelpefunksjonen (M0, M26, M33-Kand, 6M8, 8M20, navn med «mot M25»).
3. Kontroll i nettleseren (bare lesing): Duell, Turnering, Treningsbotter og Karusell viser 5M-prefiks, og ingen steder viser bare «M26».
4. Jeg viser deg resultatet.
5. Commit og push etter ditt ja.

## Spørsmål

- Skal «5M» også stå foran i oppsummeringstekster som «Trener videre fra 5M36 …», slik planen sier?
