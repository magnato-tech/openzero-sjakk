# Plan 035: Monrad-turnering (sveitsisk system) for 5×5-botter

**Status:** Bestilt og godkjent av brukeren 18.11.2026 (selvstendig arbeid i tre timer). Motor og skriptkjører bygget og testet, skjermbilde i Turnering under bygging.
**Dato:** 18. november 2026
**Gjelder:** `src/neuralLab/monrad.ts` (ren motor), `monradRunner.ts` og `MonradPanel.tsx` (kjører og skjermbilde, ny modus «Monrad (sveitsisk)» i Turnering). Ingen endring i botene eller ratingene deres; Elo regnes ut og vises, men skrives ikke til botene.

## Formatet

- **Deltakere:** alle 5×5-botter med søkedybde D0 i botlisten (ikke kandidatbotter med «-Kand»), pluss de to nytrente (L og M). D1-botter og 6M/8M-botter er ikke med (6M/8M spiller ikke 5×5, og D1 er mye tregere).
- **Runde 1:** øvre halvdel mot nedre halvdel etter seeding: plass i mot plass i + n/2. Seeding = botens eksisterende rating (`initialLabElo`), og ved lik rating høyest generasjonsnummer først.
- **Runde 2 og utover (Monrad):** rangert etter poengsum; den høyest rangerte uparede spilleren møter den nærmeste i poengsum som den ikke har spilt mot (ingen omkamper, med tilbakesporing). Ved odde antall får den lavest rangerte uten tidligere frirunde frirunde (full poengsum, ingen partier).
- **Antall runder:** 15.
- **Oppgjør:** flere partier mot hverandre per runde (standard 10, halvparten med hver farge, fra samme åpning), D0 mot D0 på 5×5. Åpningen er varierte (4 tilfeldige åpningshalvtrekk med seed, forkastes hvis avgjort) fordi partier fra samme startstilling blir nesten like (målt 18.11.2026). Poeng: seier 1, remis 0,5 per parti.
- **Rangering:** total poengsum, høyest øverst. Tiebreak: Buchholz (sum av motstandernes poengsum), så seeding.
- **Rating (Elo-formelen):** E = 1/(1 + 10^((Rb − Ra)/400)), maksimal sannsynlighet over alle partier, remis = ½. Anker: M0 (utrent) = 100 (tilfeldig spill = 100). Standardfeil og «ytelsesrating fra score» (snittrating til motstanderne + 400·log10(s/(1−s))) vises også.

## Hva som ble bestemt underveis
- To partier per oppgjør (første forslag) gir bare ca. 30 partier per bot og en standardfeil på ca. 95 Elo. 10 partier per oppgjør gir 150 partier per bot og ca. ±47 Elo. Boter spiller ca. 35 ms per parti, så en full turnering på 128 botter tar ca. 6 minutter.
- Ingen rating skrives til botlisten (ingen publisering). Resultatet ligger som rapport og i et eget lagringsområde.

## Slik kontrolleres det
Tester i skript: runde 1 parer i mot i + n/2; 15 runder med 128 og 127 spillere gir ingen omkamper og én frirunde høyst per spiller; Monrad-parene har langt mindre poengforskjell enn tilfeldig; Elo-løseren gjenvinner skjulte ratinger (korrelasjon 0,95); en kjørt turnering gir sum score = poeng delt ut.
