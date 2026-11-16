# Implementeringsplan: Ny, ren arbeidsflyt i Treningslab (monday.com-modell)

## 1. Mål og Arbeidsflyt
Treningslabben (`NeuralTrainingLabView.tsx`) bygges om fra én uoversiktlig side til **to tydelige hovedfaner** med en rendyrket 3-stegs arbeidsflyt:

1. **Hovedfane 1: `Aktiv Trening (60 %-motor)`** — Kun det du trenger mens du trener:
   - **Trinn 1 – Utgangspunkt (Kandidat & Frossen motstander):** Kompakt velger der du med ett klikk kan sette høyest rangerte bot (eller valgfri bot sortert på rating) som *Lærende kandidat* og *Frossen modell*.
   - **Trinn 2 – 60 %-motoren & 5×5-brett:** Venstre side viser 5×5-brettet (Live trening / Spill mot valgt bot). Høyre side viser et rent **60 %-fremdriftskort** med start/stopp/hurtigblokk, pågående måleblokk (`seire / avgjorte partier`), tydelig 60 %-terskelindikator og kompakte innstillinger.
   - **Trinn 3 – «Nye frosne versjoner i denne økten» (Staging-liste):**
     - Hver gang kandidaten oppnår **$\ge 60\text{ \%}$ seier** mot den frosne modellen, fryses den nye versjonen og legges i denne økt-listen.
     - **Sortering:** Nyeste frosne versjon ligger alltid øverst (`generationIndex` synkende).
     - **Valg & Lagring:** Hver rad har en avkrysningsboks (forhåndsvalgt som standard), samt knapper i toppen av tabellen for **«Lagre valgte i Komplett Tabell»** og **«Lagre alle nye i Komplett Tabell»**.
     - Når versjoner lagres til Komplett Tabell, markeres de som `Lagret i Komplett Tabell ✓` (og synkroniseres til turneringslisten og IndexedDB/localStorage), slik at staging-listen holdes ryddig og oversiktlig.

2. **Hovedfane 2: `Komplett Tabell & Gamle Lister`** — Master-arkiv og teknisk dybdeanalyse:
   - **Den Komplette Bot-tabellen (Master-tabell):**
     - Viser alle lagrede versjoner i arkivet.
     - **Standardsortering:** Høyest **Turneringsrating ($\downarrow$)** øverst som standard, med ett-klikks kolonne- og knappsortering på *Turneringsrating ($\downarrow/\uparrow$)*, *M-versjonsnummer ($\uparrow/\downarrow$)*, *Kvalifiserings-%* og *Adam-steg*.
     - **Hurtighandlinger per rad:** *«Sett som Kandidat & Frossen i Treningslab»*, *«+ Velg til turnering»* og *«Spill mot»*, samt hurtiguttak for opptil 16 turneringsbotter.
   - **Undermeny for Gamle Lister & Dybdeanalyse (kun inne på Fane 2):**
     - **Utviklingsgraf & $V(s)$-distribusjon:** Sanntids `LiveMetricDashboard` ($V(s)$-verdifunksjon) og den sammenhengende 60 %-utviklingsgrafen flyttes hit fra treningssiden.
     - **50 % → 60 % Innsatstabell & Måleblokker:** Historiske måleblokker og innsats per generasjon.
     - **Elo-kalkulator, Rapport (CSV) & Verifikasjon (10 tester):** De eldre spesialverktøyene samles ryddig her.

---

## 2. Konkrete endringer i kodebasen

### A. Tilstand og Staging-mekanikk i `src/components/NeuralTrainingLabView.tsx`
- Innfør en toppnivå-fanevelger `labMainWorkspaceTab: 'active_workflow' | 'complete_table_and_history'` (standard: `'active_workflow'`).
- Innfør sporing av hvilke generasjoner som er lagret i den permanente komplette tabellen (`committedRefIds: string[]`, persistert i `localStorage` under nøkkelen `'avachess_neural_lab_committed_ref_ids_v1'`, initialisert med eksisterende `M0`–`M22` ved oppstart).
- Når motoren fryser en ny versjon ved $\ge 60\text{ \%}$ seier (f.eks. `M23`, `M24` osv.), dukker den automatisk opp i **«Nye frosne versjoner i denne økten»** (filtrert på `ref.refId` som ennå ikke er i `committedRefIds`, eller fremhevet som ny i økten) sortert med **nyeste øverst**.
- Legg til `selectedStagingRefIds: string[]` slik at brukeren kan krysse av/på enkeltrader eller klikke **«Lagre alle i Komplett Tabell»** / **«Lagre valgte (N) i Komplett Tabell»**.
- Ved lagring:
  1. De valgte versjonene legges til i `committedRefIds`.
  2. `labTournamentBots` oppdateres og lagres til IndexedDB (`saveTournamentBotsToIDB`) og løftes til `App.tsx` via `onUpdateTournamentBots`.
  3. Brukeren får en tydelig bekreftelse med direkteknapp for å åpne `Komplett Tabell` eller fortsette treningen.

### B. Oppstramming av `Aktiv Trening`-visningen (Fane 1)
- Fjern `LiveMetricDashboard`, de 6 underfanene og de dupliserte versjonskortene fra Fane 1.
- Bygg et rent, visuelt 3-stegs oppsett:
  1. **Toppkort (Steg 1 – Kandidat & Frossen Motstander):** Viser aktiv kandidat, aktiv frossen motstander, hurtigknapp for *«Sett høyest rangerte bot som Kandidat & Frossen»*, og nedtrekksmenyer sortert etter høyest rating.
  2. **Midtseksjon (Steg 2 – 5×5-brett + 60 %-Målekort):**
     - Venstre (5 kol): 5×5 sjakkbrett med Live Trening / Spill mot bot og 1-ply trekkvurdering.
     - Høyre (7 kol): Stor, tydelig **60 %-fremdriftsmåler** for pågående måleblokk mot frossen referanse, nøkkeltall (Seire, Tap, Remis, Nåværende seiersprosent vs. 60 %-krav), Start/Pause/Fullfør-knapper og sammenleggbare hyperparametere/stoppbetingelser.
  3. **Bunnseksjon (Steg 3 – Nye frosne versjoner i denne økten):**
     - Ren tabell sortert med **nyeste frosne øverst**.
     - Kolonner: Avkrysning, Ny Versjon (`M-tag`), Slo motstander (`Mot M..`), Seiersandel i kvalifiseringsblokk ($\ge 60\text{ \%}$), Partier/Steg brukt, Estimert Elo, Status og Handling.
     - Aksjonslinje med **«Velg alle / Fjern valg»**, **«Lagre valgte i Komplett Tabell»** og **«Lagre alle nye i Komplett Tabell»**.

### C. Strukturering av `Komplett Tabell & Gamle Lister` (Fane 2)
- Øverst i Fane 2 ligger en ren undermeny med:
  1. **`Komplett Bot-tabell & Turneringsuttak` (Standardvisning i Fane 2):**
     - Sortert etter **Høyest Turneringsrating ($\downarrow$)** som standard.
     - Inkluderer hurtigfilter (Alle lagrede botter / Kun topp 16 / Kun partalls-rating) og kolonne-sortering.
     - Direkteknapp på hver rad for å sende en bot tilbake til Fane 1 som ny *Kandidat & Frossen motstander*.
  2. **`Utviklingsgraf & V(s)-analyse`:** Viser `LiveMetricDashboard` og 60 %-utviklingsgrafen.
  3. **`Gamle Lister: Måleblokker & 50%→60% Tabell`:** De historiske blokk- og innsatslistene.
  4. **`Elo-kalkulator, Rapport & Verifikasjon`:** Eksportverktøy, manuell Elo-kalkulator og de 10 verifikasjonstestene.

---

## 3. Verifikasjon
1. Kontroller at **Fane 1 (Aktiv Trening)** er fri for dupliserte tabeller, gamle lister og $V(s)$-støy, og kun viser de 3 stegene i arbeidsflyten.
2. Kontroller at nye versjoner som når $\ge 60\text{ \%}$ seier legger seg øverst i økt-listen (**Nye frosne versjoner**), og kan lagres enkeltvis (med avkrysning) eller samlet med ett klikk over i **Komplett Tabell**.
3. Kontroller at **Komplett Tabell** i Fane 2 sorterer på **Høyest rating øverst** som standard, og at tekniske grafer og gamle lister fungerer sømløst inne på Fane 2.
4. Kjør `compile_applet` og `lint_applet` uten feil.
