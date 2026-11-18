# Plan 031: Botlisten vises før den skrives til databasen

**Status:** Godkjent og bygget 18.11.2026. Vist på localhost:3001
**Dato:** 18. november 2026
**Gjelder:** `loadOrInitializeEightLabTournamentBots` i `labTournamentBots.ts` (oppstartslasting), og hvordan `App.tsx` bruker resultatet. Ingen endring i botene, ratingene eller i hva som lagres.

## Problem

Duell viser «Ingen lab-botter er lastet ennå», og Turnering er blank. Begge venter på botlisten som `App.tsx` laster ved oppstart.

Målt i en kopi av appen (18.11.2026):
- Sjekkpunktet leses på 0,5 sekunder (124 generasjoner), og 125 botter hentes ut.
- Siste steg i lasteren er `await saveTournamentBotsToIDB(normalized)`: alle botene (med vekter) skrives om til databasen **hver gang appen åpnes**, og lasteren leverer ikke listen før skrivingen er ferdig. Skrivingen ferdigstilles ikke på over to minutter, og det kommer ingen feilmelding.
- Første forsøk samme dag tok ca. 25 sekunder, så problemet er ikke jevnt.

Årsaken til at skrivingen er treg eller henger, er ikke fastslått (mange botter og store vektlister, mulig konflikt med andre skrivinger). Planen fjerner avhengigheten, uavhengig av årsaken.

## Løsning

### 1. Lever listen først
- Lasteren returnerer `normalized` med en gang den er laget. Skrivingen til databasen starter i bakgrunnen og avventes ikke.
- Feil i skrivingen logges (konsoll) og vises ikke for brukeren som tom liste. Neste oppstart prøver på nytt.

### 2. Skriv bare når noe er endret
- Før skrivingen sammenlignes den nye listen med den lagrede: samme antall, samme `id` og samme `weightsChecksum` og samme ratingfelter betyr ingen skriving.
- Normalt er listen uendret mellom to oppstarter, så skrivingen blir sjelden.

### 3. Vis tilstanden hvis lasting tar tid
- Duell og Turnering viser «Laster botter …» (ikke «Ingen botter») så lenge listen ikke er ferdig lastet, og først «Ingen botter» hvis lastingen faktisk er ferdig og tom.
- Appen får en liten tilstand `labBotsLoaded` for dette.

## Det som ikke endres
- Hva som lagres, formatet, ratinger og botenes innhold.
- Treningslaben og karusellen.
- Standard oppførsel når alt går raskt: samme liste, bare uten ventetid.

## Slik bygges og kontrolleres det
1. Haiku-agent får et presist oppdrag (punkt 1–3).
2. Tester i skript (minnebasert IndexedDB som i plan 029): lasteren leverer listen uten å vente på skriving; en treg eller feilende skriving endrer ikke resultatet; uendret liste gir ingen skriving, endret liste gir skriving; «Laster botter» vises før listen er klar.
3. Typesjekk og bygg.
4. Kontroll i nettleser (min kopi): Duell og Turnering viser botene innen få sekunder.
5. Jeg viser deg resultatet. Commit og push etter ditt ja.

## Risiko
- Hvis siden lukkes før bakgrunnsskrivingen er ferdig, mister vi ikke noe (listen leses på nytt fra sjekkpunktet neste gang).
- To skrivinger samtidig (bakgrunnsskriving og lab) må ikke ødelegge hverandre: skrivingen bruker samme transaksjoner som i dag, og endringssjekken reduserer antall skrivinger.

## Spørsmål
- Er «Laster botter …» riktig tekst, eller vil du ha en annen?
