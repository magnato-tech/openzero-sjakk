# Plan 001: Turnering med én konfigurasjonsblokk og én startknapp

**Status:** Committet 16.11.2026
**Dato:** 16. november 2026
**Gjelder:** fanen Turnering (`src/components/TournamentView.tsx`)

## Problem

En turnering kan i dag startes fra fem steder, og ratingen lagres ulikt avhengig av hvor:

| Knapp | Hva den gjør | Lagres ratingen? |
|---|---|---|
| Start (16 partier samtidig) | Én turnering, runde for runde | Nei, krever «Oppdater rating» |
| Simuler runde N | Én runde | Nei |
| Lyn-simuler alle | Én turnering, raskt | Nei, krever «Oppdater rating» |
| Kjør N turneringer | N turneringer | Ja, automatisk |
| Simuler parti / runde (i brett og rundeliste) | Ett parti eller én runde | Nei |

Resultat: 10 turneringer ble valgt, men bare én ble spilt, og ingenting ble lagret.

## Mål

- All konfigurasjon samlet i **én blokk**.
- **Én** startknapp.
- Ratingen lagres **alltid på samme måte**, uansett antall turneringer og visning.

## Løsning

### 1. Blokken «Konfigurer turneringen» (rett under overskriften)

| # | Valg | Innhold |
|---|---|---|
| 1 | Brett | 5×5, 6×6, 8×8 (7×7: «Kommer senere») |
| 2 | Deltakere | Dagens «Last inn botter» med forvalg |
| 3 | Møter | «Én gang» eller «Hvit og svart» (standard). «4× serie» fjernes, det dekkes av antall turneringer |
| 4 | Antall turneringer | 1 (standard), 3, 5, 10 |
| 5 | Visning | «Bare resultat (raskt)» (standard) eller «Se partiene». «Se partiene» bare når antall = 1, og da vises valget for fart |
| 6 | Oppsummering | F.eks. «32 botter · hvit og svart · 10 turneringer = 9 920 partier · 5×5 · maks 100 halvtrekk. Ratingen lagres automatisk når alt er ferdig.» |
| 7 | **Start** | Stor gul knapp. Blir rød «Stopp» mens det kjører. Grå med forklaring når færre enn 2 deltakere |

Mens en turnering kjører, er valgene i blokken låst.

### 2. Lagring av rating

- Lagres **automatisk** når alle partiene i alle turneringene er spilt. Melding: hvor mange partier og hvor mange botter som fikk ny rating.
- Trykkes **Stopp**, lagres ingenting. Melding: «Turneringen ble stoppet. Ingen rating er lagret.»
- Knappen «Oppdater rating i hovedtabellen» fjernes.
- Barnebottene lagres aldri med ny rating (som i dag).

### 3. Under og etter kjøring

- Fremdrift som i dag: «Turnering 4 av 10 · 3 968 av 9 920 partier», med varsel om ikke å bytte fane eller laste siden på nytt.
- Etter kjøring: grønn melding som i dag. Tabellen viser siste turnering.

### 4. Det som fjernes

- Knappene: Start (16 samtidig), Pause, Simuler runde, Lyn-simuler alle, Nullstill, Vis/skjul brett (erstattes av «Visning»), Kjør N turneringer, Simuler parti, Simuler runde i rundelisten, Oppdater rating i hovedtabellen.
- Den gamle linjen med hastighet, format og flerserie (innholdet flyttes inn i blokken).

### 5. Det som ikke endres

- Stillingstabellen og Elo-beregningen (barnebotter fast på 100, K-faktor).
- Bottene er fryst. Hver bot spiller med sin egen D.
- Partilengde (100 / 150 / 200 halvtrekk) og spillkoden i `matchRunner`.
- Fanene Duell, Dybde og Treningsbotter.

## Slik bygges og kontrolleres det

1. Haiku-agent får et presist oppdrag basert på denne planen.
2. Jeg går gjennom koden og kjører typesjekk.
3. Prøver med kopi av dataene og Firestore stengt, og setter alt tilbake etterpå:
   - 1 turnering, «Bare resultat» → rating lagret automatisk
   - 3 turneringer → riktig antall partier og lagret
   - 1 turnering, «Se partiene» → rating lagret når siste parti er spilt
   - Stopp underveis → ingenting lagret, tydelig melding
4. Jeg viser deg fanen på localhost:3100.
5. Commit etter ditt ja. Status i denne planen oppdateres til «Bygget» og «Committet».
