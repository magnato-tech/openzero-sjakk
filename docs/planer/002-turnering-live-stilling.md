# Plan 002: Stillingen oppdateres live mens turneringen kjører

**Status:** Committet 16.11.2026
**Dato:** 16. november 2026
**Gjelder:** fanen Turnering (`src/components/TournamentView.tsx`)

## Problem

Når en turnering kjører med «Bare resultat», spilles partiene i bakgrunnen. Fremdriften øverst teller opp («450 av 2 976 partier»), men stillingstabellen under står på 0 for alle til hele serien er ferdig. Det ser ut som om ingenting skjer.

Selve spillet og lagringen virker. Partiene blir bare ikke vist i tabellen før til slutt.

## Mål

- Stillingstabellen viser poeng, seire, remis, tap og Turn-Elo **underveis**.
- Det er tydelig hvilken turnering i serien tabellen viser.
- Lagringen av rating endres ikke.

## Løsning

1. **Tabellen oppdateres fortløpende** for turneringen som spilles nå. Partiene som er ferdige, legges inn i tabellen i små porsjoner, flere ganger i sekundet, så siden fortsatt svarer.
2. **Fremdriftslinjen «Fremdrift (5x5): X / Y partier i gjeldende turnering»** teller opp sammen med tabellen.
3. **Ny turnering i serien:** tabellen starter på 0 igjen for turnering 2, 3 osv. Overskriften over tabellen sier «Viser turnering 2 av 3». Ratingen som ble målt i turnering 1, er startverdien i turnering 2, slik serien regner i dag.
4. **Etter serien:** tabellen viser siste turnering, som i dag, og den grønne meldingen viser totalen.
5. **Stopp:** tabellen viser partiene som rakk å bli spilt, men ingenting lagres (som i dag).

## Det som ikke endres

- Én Start-knapp, konfigurasjonsblokken og automatisk lagring (plan 001).
- Elo-beregningen, barnebottene fast på 100, fryste botter, D per bot.
- Partilengde og spillkode.

## Slik bygges og kontrolleres det

1. Haiku-agent får et presist oppdrag basert på denne planen.
2. Jeg går gjennom koden og kjører typesjekk.
3. Prøver med kopi av dataene og Firestore stengt, og setter alt tilbake etterpå:
   - 1 turnering: tabellen fylles underveis, rating lagres til slutt
   - 3 turneringer: tabellen fylles for hver turnering, overskriften viser riktig nummer
   - Stopp underveis: tabellen viser spilte partier, ingenting lagret
4. Jeg viser deg fanen på localhost:3100.
5. Commit etter ditt ja.
