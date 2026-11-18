# Plan 029: Lagring som ikke vokser med antall botter (krasj ved 118 av 200)

**Status:** Godkjent og bygget 18.11.2026, testet i skript. Ikke prøvd med ekte IndexedDB
**Dato:** 18. november 2026
**Gjelder:** `checkpointStore.ts` (`saveAtomicCheckpointToIDB`, lasting), `trainerCore.ts` (`serializeCheckpoint`), `NeuralTrainingLabView.tsx` (når det lagres). Alle generasjoner skal fortsatt lagres, ingen valg som fjerner botter.

## Problem

En treningskjøring på 200 nye botter stoppet etter 118. Alle lagrede botter er trygge, men kjøringen døde. Målet med laben er en **tett stige av versjoner**, så vi skal ikke spare på botene. Vi skal spare på det som lagres om og om igjen.

## Det jeg fant i koden (lest, ikke kjørt)

1. `serializeCheckpoint` tar **med alle frosne generasjoner** (`references`) hver gang.
2. `saveAtomicCheckpointToIDB` leser hele `checkpoint_current` (182 MB) inn i minnet, skriver den som `checkpoint_previous` (180 MB), skriver et nytt `checkpoint_current` (182 MB), og skriver i tillegg **hver eneste frosne generasjon på nytt** under `checkpoint_model_Mx` (omtrent 1,25 MB hver).
3. Dette skjer ved **hvert fullførte parti som er delelig med 20** og ved hver måleblokk (ca. hvert 25.–100. parti), altså flere ganger i minuttet.
4. Målt (lest, ikke skrevet): botene er ca. 1,25 MB hver, de to checkpointene 180–182 MB. 141 generasjoner × 1,25 MB ≈ 176 MB, så **nesten hele checkpointet er generasjonene**, ikke treningsminnet.
5. Alt dette vokser rett opp med antall botter: ved 118 generasjoner flytter hver lagring godt over 500 MB gjennom minnet og IndexedDB. Det er sannsynlig årsaken til krasjet (minne eller lagringsgrense), men ikke bekreftet.

## Løsning

### 1. Lagre bare det som er nytt
- Ved periodisk lagring (hvert 20. parti) og ved måleblokker skrives **kun trenerens tilstand** (kandidatnettet, optimizer, erfaringsminnet, tellerne) og en **liste over generasjonsnøkler** (`M0 … M118`), ikke selve generasjonene.
- En frossen generasjon skrives til `checkpoint_model_Mx` **én gang**, når den lages (og ved import eller gjenoppretting).
- `checkpoint_current` blir dermed rundt 5–10 MB og vokser ikke med antall botter. `checkpoint_previous` blir like liten.

### 2. Gjenoppretting fungerer som før
- Ved lasting hentes generasjonene fra sine egne nøkler (finnes allerede: `loadModelGenerationFromIDB`).
- **Gamle checkpoints** (med generasjonene inni) leses fortsatt riktig. Ingenting må migreres, og nye lagringer er bare mindre.
- Eksport og import av .json beholder sitt format (der skal alt være med).

### 3. Sjeldnere tungt arbeid
- Periodisk lagring går fra hvert 20. parti til **hvert 100. parti eller hvert minutt** (det som kommer først). Fordi lagringen nå er liten, er dette ikke nødvendig for minnet, men det sparer lagring og tid. Lukker du fanen, mister du høyst ett minutt.
- Måleblokk-lagring og ny-bot-lagring beholdes.

### 4. Minne under trening
- Sjekk (måling) om frosne generasjoner i minnet blir hengende. Kandidaten trenger bare den aktive motstanderen. Er det en lekkasje i listen, slippes eldre modeller fra minnet (de ligger i IndexedDB) og lastes inn igjen ved behov (for eksempel i Turnering).

## Det som ikke endres
- Antall lagrede botter, navn, ratinger, tidslogg (plan 028).
- Standard trening og resultater (vekter blir bit-identiske for samme seed).
- Eksportfilen og gamle checkpoints.

## Slik bygges og kontrolleres det
1. **Måling først (før noe endres):** liten kjøring i skript (ikke i appen) som simulerer 120 generasjoner og viser lagrings­størrelse og tid per lagring i dag og etter endring.
2. Haiku-agent får et presist oppdrag (punkt 1–3), og jeg gjennomgår.
3. Tester i skript: lagring og gjenoppretting gir identisk tilstand (hash av vekter) både med nytt og gammelt format; `checkpoint_current` er under 15 MB med 150 generasjoner; ingen generasjon går tapt.
4. Typesjekk og bygg.
5. Kontroll i nettleser på en **kopi** (ikke din database): kort kjøring med mange korte generasjoner (0,5 min), størrelsen på `checkpoint_current` holder seg flat, og minnebruken (JS-heap) vokser ikke med antall botter.
6. Jeg viser deg tallene. Commit og push etter ditt ja.

## Risiko
- Lagring og gjenoppretting er kritisk kode. Derfor leser nye og gamle format begge veier, og jeg tester gjenoppretting mot den ekte 182 MB-filen i en kopi, aldri i din database.
- Hvis kjøringen din ikke krasjet på grunn av dette, hjelper endringen likevel (mindre lagring), men årsaken kan være en annen. Måling i punkt 5 viser om minnet nå er flatt.

## Spørsmål
- Er «hvert 100. parti eller hvert minutt» riktig for periodisk lagring, eller vil du ha det oftere?
