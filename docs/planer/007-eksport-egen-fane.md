# Plan 007: Bedre eksport til AvaChess, lett tilgjengelig

**Status:** Committet 17.11.2026
**Dato:** 17. november 2026
**Gjelder:** ny fane «Eksport», AvaKonfig, botsiden (`AvaKonfigView.tsx`, `avachessBrainExport.ts`, ny `ExportView.tsx`, `App.tsx`, `LabBotDetailView.tsx`)

## Problem

- Eksporten ligger nederst i fanen AvaKonfig, under barnebottene. Den er lett å overse.
- Den gjelder bare 5×5, og fila er alltid en «prøvefil».
- Du ser ikke hvilke plasser på ratingstigen (100–500) som er tomme, eller hva som er endret siden forrige eksport.
- Du kan ikke velge hvor sikker en rating må være for å eksporteres. I dag holder det med 10 partier.
- Det finnes ingen måte å eksportere én enkelt bot fra botsiden.

## Mål

Én tydelig fane der du ser ratingstigen, velger hva som skal med, og laster ned fila med ett klikk.

## Løsning

### 1. Egen hovedfane «Eksport»

Ligger i menyen etter AvaKonfig. AvaKonfig beholder barnebottene og får en lenke «Gå til Eksport».

### 2. Konfigurer eksporten (én blokk, samme mal som Turnering og Treningslab)

| # | Valg | Innhold |
|---|---|---|
| 1 | Brett | 5×5. 8×8 og 6×6 vises med «Kommer senere» (krever at kontrakten med AvaChess utvides) |
| 2 | Krav til rating | Minst 10 partier (oransje), 30 (gul, standard) eller 50 (grønn). Bare botter som oppfyller kravet, får plass |
| 3 | Dybde | D0 (standard). D1 vises grått med «Når AvaChess støtter D1» (spørsmål 7 i kontrakten) |
| 4 | Type fil | «Prøvefil» eller «Endelig fil». Endelig fil kan bare velges når alle valgte botter har minst 30 partier |
| 5 | Oppsummering | F.eks. «5×5 · D0 · minst 30 partier · 18 plasser fylt av 201 · 3 endret siden forrige eksport» |
| 6 | **Last ned** | Stor gul knapp. Laster ned `.jsonl` med samme kontroller som i dag |

### 3. Ratingstigen

- Rutenett med alle plasser 100, 102 … 500, slik AvaChess viser det. Fylte plasser er farget etter ratingtrinn (oransje, gul, grønn), og tomme er grå.
- Klikk på en plass for å se hvilken bot som ligger der. Er flere botter på samme plass, velger du hvilken.
- Under rutenettet står en liste over botter som ikke kom med, og hvorfor (for eksempel «under 30 partier» eller «D1»).

### 4. Endret siden forrige eksport

- Hver nedlasting huskes lokalt i nettleseren: tidspunkt, brett, plasser og kontrollsum per plass.
- Tabellen merker plasser som er **nye**, **endret** (ny hjerne eller annen bot) eller **uendret** siden forrige eksport.
- En liten historikkliste viser de siste eksportene.

### 5. Eksport fra botsiden

Knappen **«Eksporter denne hjernen»** på botsiden laster ned én pakke for botten, på plassen ratingen gir. Den er grå med forklaring hvis kravet til rating ikke er oppfylt.

### 6. Senere (ikke i denne planen)

- Sending direkte til AvaChess (`PUT`), når de har gitt oss adresse og nøkkel.
- 8×8 og D1, når kontrakten er utvidet og AvaChess har svart.

## Det som ikke endres

- Pakkeformatet `openzero-brain.v1` og kontrollene før nedlasting (vektlengde, byte, SHA-256, tilbakelesing, startstilling).
- Barnebottene i AvaKonfig og plass 100 (hjernen uten vekter).

## Slik bygges og kontrolleres det

1. Haiku-agent får et presist oppdrag basert på denne planen.
2. Typesjekk.
3. Kontroll:
   - Fila inneholder bare botter som oppfyller kravet, og er identisk med dagens fil for samme valg.
   - Ny eksport etter en ratingendring viser riktige «nye» og «endret».
   - Eksport fra botsiden gir én gyldig pakke.
4. Jeg viser deg fanen på localhost:3100.
5. Commit og push etter ditt ja.
