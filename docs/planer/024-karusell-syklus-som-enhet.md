# Plan 024: «Antall turneringer» i karusellen blir «Antall sykluser»

**Status:** Utkast 17.11.2026, venter på godkjenning
**Dato:** 17. november 2026
**Gjelder:** `RatingRunPanel.tsx`, `ratingRunner.ts` (stoppregel og tellere), små tillegg i `ratingEngine.ts` (syklusstyring). Ratingregningen og trekningen endres ikke.

## Problem

Valget «Antall turneringer» teller enkeltturneringer på 8 botter. Satt til 2 stopper løpet etter to ekstern-runder, før brohodene er klare og før noen intern turnering er spilt, så nesten ingen botter får rating. Valget er lett å misforstå og ødelegger konseptet.

## Ny definisjon

**En «turnering» i karusellen er en hel syklus**, med to deler:

1. **Ekstern fase:** ekstern turnering gjentas (med de samme representantene) til hver kategori har et brohode med usikkerhet på høyst ±50 (tak 8 runder, som i dag).
2. **Intern fase:** i **hver kategori** spilles interne turneringer (8 botter, alle mot alle, med 2 brohoder som faste punkter) helt til **alle botter i kategoriens utvalg har fått spilt en intern turnering**. Bruker kategorien 6 «andre» per turnering, blir det for eksempel 3 interne for 16 botter i utvalget (14 andre botter fordelt på 3 turneringer), og 1 intern for 6 eller færre.

Syklusen er ferdig når intern fase er ferdig for alle kategorier. Første syklus er lengst (flere ekstern-runder for å få brohodene). Senere sykluser har bare en ekstern runde (brohodene finnes allerede) og så den interne fasen.

## Endringer

### 1. Valget «Kjør»

| I dag | Nytt |
|---|---|
| Kontinuerlig | Kontinuerlig |
| **Antall turneringer** (tallfelt, standard 10) | **Antall sykluser** (tallfelt, standard 1) |
| Til klokken | Til klokken |

- «Antall sykluser» stopper etter at den siste syklusen er helt ferdig (også intern fase i alle kategorier). Pågående syklus fullføres alltid.
- **Til klokken** og **Stopp** avslutter midt i en syklus når tiden er ute eller du trykker Stopp. Partiene som er spilt, er lagret i loggen, og løpet fortsetter fra samme sted neste gang.
- Under valget står en kort forklaring: «Én syklus = ekstern runde til brohodene er klare, så interne runder til alle botter i alle kategorier har spilt.»

### 2. Tellere og status

- Statuskortet viser **«Sykluser ferdig»** som hovedtall, og under det i liten skrift «(ekstern 4 · intern 7 turneringer)» for den pågående og forrige syklusen.
- En fremdriftslinje for **syklusen**: «Syklus 1 · ekstern fase 3 av maks 8 · intern fase: 5M-D0 2 av 3 · 6M 0 av 2 · 8M 0 av 1».
- Hvileteksten «Hviletid mellom turneringer» blir «Hviletid mellom turneringene i syklusen».
- Tidsanslaget («Omtrent N partier per syklus») bruker den nye definisjonen (alle valgte botter spiller intern) og blir dermed riktigere.

### 3. Det som ikke endres

- Hvordan ekstern og intern turnering trekkes, brohode-kravet (±50, 40 partier), rating fra alle partier samtidig og publisering.
- Valg av botter per kategori (plan 021), D1-avkrysning og kontinuerlig kjøring.
- Lagrede logger fra tidligere kjøringer (de teller partiene som før).

## Slik bygges og kontrolleres det

1. Haiku-agent får et presist oppdrag: syklusstyring (hva som er ferdig og når) i motoren eller kjøremotoren, ny stoppregel og tellere, panelets tekster og fremdrift.
2. Tester i skript (simulerte partier): én syklus gir ekstern fase til brohodene er klare, deretter interne til alle valgte botter har spilt; «Antall sykluser = 1» stopper akkurat da; «Til klokken» og Stopp midt i syklusen kan gjenopptas; antall interne per kategori følger utvalget.
3. Typesjekk og bygg.
4. Kontroll i nettleseren med testlogg som slettes etterpå: panelets valg og tekster, og en kort kjøring der vi ser sykluslinjen.
5. Jeg viser deg resultatet på localhost:3001.
6. Commit og push etter ditt ja.

## Spørsmål

- Stemmer det at intern fase skal fortsette til alle valgte botter i hver kategori har spilt en intern turnering (slik planen sier), og ikke bare ett fast antall interne turneringer?
