# Plan 030: Botlisten uten vekter, vekter som Float32 i egne nøkler

**Status:** Godkjent og bygget 18.11.2026, testet i skript (47 kontroller). Ikke prøvd med ekte IndexedDB i nettleser. Utvidet etter funn samme dag
**Dato:** 18. november 2026
**Gjelder:** `labTournamentBots.ts` (`saveTournamentBotsToIDB`, `loadTournamentBotsFromIDB`), og hvor botlisten ellers leses direkte fra IndexedDB. Ingen endring i nettverket, treningen eller spillestyrken.

## Funn som gjorde planen viktig (18.11.2026)

Botlisten (`tournament_lab_bots_v2_m22`) lagres som **én verdi** i IndexedDB, med alle vektene som lange tallister inni. Nettleseren tillater høyst ca. **133 169 152 byte** i én lagret verdi. Listen med 141 botter ligger på ca. 132,8 MB: det er ikke plass til flere. Forsøk på å legge til to botter ga «The serialized keys and/or value are too large (size=133 245 387, max=133 169 152)». `saveTournamentBotsToIDB` svelger feilen, så skriving av listen feiler stille. Dette forklarer trolig hengende oppstart (Duell/Turnering), nye botter som ikke blir lagret i listen, og kan ha vært med på krasjet ved 118 av 200.

## Ny lagring

1. **Vekter som binær Float32** under egen nøkkel per bot: `lab_bot_weights_<botId>` (en `Float32Array` / `ArrayBuffer`, 59 649 tall for 5×5 = 239 KB, større for 6M/8M). Float32 er det nettverkene regner i, så det er **tapsfritt**. Ingen Float16.
2. En liten sidepost `lab_bot_weights_meta_<botId>` med `{ checksum, length }`, så vi kan se om vektene må skrives på nytt uten å lese hele vektposten.
3. **Selve botlisten** lagres uten `weights`, med feltet `weightsStorage: 'f32'` på hver bot. Listen blir noen få hundre KB selv med tusenvis av botter.
4. **Skriving:** vektene til en bot skrives bare når nøkkelen mangler eller sjekksummen er endret. Listen skrives alltid slank. Skrivingen kan deles i flere transaksjoner (først vektene, så listen), slik at ingen enkelt verdi er stor.
5. **Lesing:** listen leses, og vektene hentes fra sine nøkler og settes tilbake i `weights.params` (som i dag), slik at resten av appen ser nøyaktig samme objekter. **Gamle lister** (vekter inni) leses som før, og skrives ut i det nye formatet første gang listen lagres. Mangler en vektnøkkel, regnes listen som ugyldig, og appen faller tilbake til å bygge listen fra sjekkpunktet (som i dag ved manglende liste). Ingenting kastes.
6. Alt som leser nøkkelen `tournament_lab_bots_v2_m22` direkte (grep), bruker den felles lese-/skrivefunksjonen, slik at ingen leser den slanke listen uten vekter ved en feil.

## Det som ikke endres
- Nettverkene, treningen, ratinger og eksportformatet (.json-eksport og AvaChess-eksport lager fortsatt sine tallister fra de lastede vektene).
- Botenes vekter: en bot som er lagret og lastet skal ha **bit-identiske** vekter.
- Sjekkpunktene (`checkpoint_current`, `checkpoint_model_*`) fra plan 029.

## Forventet gevinst
- Listen går fra ca. 133 MB (ved grensen) til noen få hundre KB, og vektene fra ca. 0,9 MB til 0,24 MB per bot (5×5). 143 botter ≈ 34 MB totalt i stedet for 133 MB, uten en enkeltverdi i nærheten av grensen.
- Oppstart og skriving blir raskere, siden bare endrede botter skrives.

## Slik bygges og kontrolleres det
1. Haiku-agent får et presist oppdrag, og jeg gjennomgår.
2. Tester i skript (minnebasert IndexedDB som i plan 029, med en fake som avviser verdier over 133 169 152 byte for å etterligne nettleseren): lagre og laste en liste gir bit-identiske vekter; gammelt format leses likt; første lagring av en gammel liste konverterer; listeverdien er under 5 MB med 500 botter; en endret bot skriver bare sin vektnøkkel; manglende vektnøkkel gir null (fallback), ikke krasj; 6M- og 8M-botter (andre lengder) roundtripper identisk.
3. Typesjekk og bygg.
4. Kontroll i nettleser på en kopi (ikke din database): Duell og Turnering åpner, en ny bot kan legges til i listen, og størrelsen på listen holder seg liten.
5. Deretter legges M129L og M218 inn i botlisten (importsiden bruker den nye lagringsfunksjonen).
6. Jeg viser deg resultatet. Commit og push etter ditt ja.

## Risiko
- Dette er kritisk lagringskode og berører alle botter. Derfor leser nye og gamle format begge veier, første lagring konverterer uten å slette de gamle postene (gamle vektfelt forsvinner først når listen skrives slankt og vektnøklene er bekreftet skrevet), og alt testes mot kopi av den ekte listen (ca. 133 MB) i skript, aldri i din database.
- Gamle versjoner av appen kan ikke lese den slanke listen (de ville se botter uten vekter). Den nye appen leser begge.
