# Plan 020: D1 for 8×8-hjerner (8M) og for 6M på 8×8

**Status:** Utkast 17.11.2026, venter på godkjenning
**Dato:** 17. november 2026
**Gjelder:** ny D1-trekkvelger for 842-hjerner (`eightByEightBrain.ts`), `matchRunner.ts`, `HumanVsBotView.tsx`, `DuelView.tsx`, `TournamentView.tsx` og `liveGameStep.ts`, `botListFilter.ts`, detaljsiden for bot (knappen som lager D1-versjon)

## Problem

Du laget en D1-versjon av 8M20 (`8M20-D1`, vises i Treningsbotter). Den dukker ikke opp i Duell når du filtrerer på 8M og D1, og er ikke spillbar noe sted.

Årsaken: **D1 finnes bare for 5×5-hjerner** (vi laget D1 på 8×8 for 5×5-modellene i plan 006). 8M-hjerner (842 inntak) og 6M-hjerner på 8×8 spiller alltid D0. Knappen som lager en D1-versjon av en bot lager derimot gjerne en D1-kopi av en 8M-bot, men kopien er ikke til å spille: den får samme D0-spill, og alle valglister skjuler den med vilje. Det er feil at knappen tilbyr det, og det er et savn at D1 ikke finnes for 8M.

## Løsning

### 1. D1-trekkvelger for 8×8-hjerner

Samme regel som D1 på 5×5 (plan 006), men med 8×8-hjernen som vurdering:
1. Finnes det trekk som gir matt med en gang, velges ett av dem.
2. Ellers, for hvert eget trekk: prøv **alle svar motparten kan gi**. Svaret gir matt mot botten: verdi −1. Remis: 0. Ellers vurderes stillingen etter svaret med 8×8-hjernen, sett fra bottens side.
3. Trekket får verdien av motpartens beste svar (laveste verdi for botten). Samme lille støy (±0,015) og tilfeldig valg mellom like gode trekk som D0.
4. Repetisjonsmappen holdes som i D0 for 8×8-hjerner.

Gjelder både **8M-botter** og **6M-botter på 8×8** (6M utvides i minnet til en 842-hjerne, så den samme velgeren kan brukes). 6M på 6×6 forblir D0.

### 2. Hvor D1 slås på

| Sted | Endring |
|---|---|
| Duell, Meg mot bot og Bot mot bot (8×8) | 8M- og 6M-botter kan velge D1. D1-filteret viser dem (nå vises bare 5M) |
| Turnering 8×8 | 8M-D1 og 6M-D1 kan velges og spiller D1. Notisen om at D1 er tregere vises |
| Se partiene (live) på 8×8 | Samme velger |
| Karusell (ratingløp) | Uendret: D1 holdes utenfor som standard. Med «Ta med D1-botter» kommer 8M-D1 og 6M-D1 med som egne kategorier |
| 5×5 og 6×6 | Uendret |

### 3. Fart

D1 regner mye mer enn D0: omtrent 30 egne trekk × 30 svar = 900 vurderinger per trekk, mot omtrent 30. Et parti med en D1-bot blir derfor omtrent 10–30 ganger tregere enn D0. Jeg måler det og skriver det i rapporten. I «Meg mot bot» regner jeg med noen tidels sekunder til ett sekund per trekk, og i turneringer og duell tar partier med D1-botter merkbart lengre tid.

### 4. Knappen som lager D1-versjon

- Den tilbys bare for botter hvor D1 faktisk kan spilles: 5M-botter (som i dag), 8M-botter (nytt) og 6M-botter (bare spillbar på 8×8, med en merknad). Ikke for brett der D1 ikke finnes.
- Den eksisterende `8M20-D1` begynner å virke med en gang planen er bygget. Ingen botter endres eller slettes.

### 5. Det som ikke endres

- D0 for alle botter, og D1 for 5M slik det er i dag.
- Hjernene og ratingene til botene.
- Karusellens regler (D1 av som standard).

## Slik bygges og kontrolleres det

1. Haiku-agent får et presist oppdrag. Test først i et skript utenfor appen: D1 tar alltid matt i ett, unngår trekk som slipper inn matt i ett, og D0 er uendret (som i plan 006). Typesjekk og bygg.
2. Måling av tid per trekk og per parti (D0 mot D1, 8M og 6M).
3. Kontroll i nettleseren (bare lesing, uten å skrive i databasen): 8M-D1 vises i Duell med D1 + 8M, og Meg mot bot spiller de første trekkene mot 8M20-D1.
4. Jeg viser deg resultatet på localhost:3100.
5. Commit og push etter ditt ja.

## Spørsmål

- Skal D1 for 6M på 8×8 være med, eller bare 8M?
