# Plan 033: D1 som lærer (valgfritt) og generasjon etter tid i 6×6-laben

**Status:** Godkjent 18.11.2026. Trener og valg i 6×6-laben bygget og testet i skript, ikke prøvd i trening i nettleser
**Dato:** 18. november 2026
**Gjelder:** 6×6-laben: `trainerCore6x6.ts` (egen enkel trener, 586 linjer), `replayBuffer6x6.ts`, `SixBySixTrainingLabView.tsx`. Gjenbruker valgtypene i `teacherOptions.ts` og kortene i `TrainingModeCards.tsx` fra plan 028. 8×8 tas ikke med.

## Utgangspunkt

Plan 028 ga 5×5-laben to valg: **Læremodus** (D1 som lærer, alle generasjoner eller hver N.) og **Ny generasjon etter tid**. Du vil ha det samme i 6×6, og med **lærer D1 som et valg, ikke som fast regel**. Standard er derfor som i dag: ingen lærer, ny generasjon ved 60 % av 100 avgjorte partier. Slår du ingenting på, oppfører 6×6-laben seg bit-identisk med før.

6×6-treneren er en egen, enklere klasse enn 5×5-treneren (en kandidat, én aktiv motstander, `runSingleTrainingGame` med TD-steg og `finalizeBlock` for opprykk). Funksjonene fra 028 kan derfor ikke tas over direkte. De bygges på nytt i samme form.

## Valg i 6×6-laben (samme to kort som i 5×5)

### Læremodus
| Valg | Betyr |
|---|---|
| **Som i dag** (standard) | Ingen lærer |
| **D1 som lærer, alle generasjoner** | Målverdien blandes med D1-vurderingen til den frosne motstanderen (forrige generasjon) |
| **D1 som lærer hver N. generasjon** | Samme, men bare i generasjon N, 2N … (N standard 10). Lærergenerasjonen kan ha egen lengde |

Innstillinger når læreren er på: **andel stillinger med lærer** (standard 25 %) og **lærerens vekt** (standard 50 %). Målet er `(1 − vekt) · dagens mål + vekt · lærerens verdi`.

### Ny generasjon
| Valg | Betyr |
|---|---|
| **Ved seiersandel** (standard) | Som i dag |
| **Etter tid** | Kandidaten fryses som ny bot hver N. minutt (2, 5 eller eget tall), uten krav om seiersandel. Lærergenerasjonen har egen tid (standard 5 min) |

Alle generasjoner lagres som egen bot og får merkelapper («tidsgenerasjon N min», «D1-lærer») og tidslogg (klokketid, partier, lærer på/av) som i 5×5.

## Slik virker læreren i 6×6

- Læreren er **D1 av den frosne motstanderen**: for en stilling prøves alle trekk, og for hvert av dem motpartens svar, og verdien av det beste trekket mot beste svar tas. Det finnes allerede en D1-trekkvelger for 6×6-botter (brukes i Duell og Turnering); den gjenbrukes, ikke skrives på nytt.
- Lærerverdien regnes ut når en overgang legges i erfaringsminnet og lagres som en ekstra målverdi. `replayBuffer6x6.ts` utvides tilsvarende (valgfrie felt, uendret når læreren er av).
- Tidsgenerasjon: samme helper som ved opprykk, uten 60 %-kravet.
- Valgene serialiseres ikke i checkpoint; laben setter dem etter gjenoppretting (som i 5×5).

## Fart og risiko

- **6M-nettet er større enn 5×5-nettet** (478 inntak mot 335), og et D1-kall på 6×6 har flere trekk å prøve. Lærerens kostnad er ukjent: på 5×5 målte vi 1,6 ganger tregere ved 25 %, men 6×6 kan bli merkbart verre. **Det måles først, før noe av valgene bygges inn i skjermbildet**, og tallet vises i teksten under valget (som «omtrent N ganger tregere»).
- Er læreren mer enn ca. 5 ganger tregere, anbefaler jeg å starte med lavere andel (10 %) eller bare hver N. generasjon. Det er valg, ikke endring av reglene.
- Alle generasjoner lagres, så vi kan måle etterpå og velge ut de beste (som i 5×5).

## Det som ikke endres

- Standard 6×6-trening, navn, lagring og eksport.
- 5×5-laben (plan 028) og 8×8.
- 6×6-botter som allerede finnes.

## Slik bygges og kontrolleres det

1. **Måling først (skript):** kostnaden per parti i 6×6 med og uten lærer (25 % og 100 %), samme seed. Resultatet legges inn i planen og i valgteksten.
2. Haiku-agent får et presist oppdrag: lærerfunksjon, utvidet erfaringsminne, tidsgenerasjon, metadata og tidslogg i `trainerCore6x6.ts` og `replayBuffer6x6.ts`.
3. Tester i skript: standard er **bit-identisk** med fasit laget før endringen (samme seed gir samme vektehash); lærerverdien stemmer med D1-trekkvelgeren; lærer på med vekt 0 gir identiske vekter; blandet mål; tidsgenerasjon fryses riktig med injisert klokke; «hver N.» gir lærer bare i generasjon N, 2N …; metadata og tidslogg.
4. Egne oppdrag for skjermbildet: valg og kort i `SixBySixTrainingLabView.tsx` (gjenbruker `LearningModeCard` og `GenerationModeCard` fra plan 028), og lagring/sending til treneren på samme måte som i 5×5.
5. Typesjekk og bygg.
6. Kort kontroll i nettleser på en kopi av databasen (ikke din): valgene vises, sendes til treneren, og en kort tidsgenerasjon (0,5 min) fryses og får riktig merkelapp.
7. Jeg viser deg fartstallene og kortene. Commit og push etter ditt ja.

## Spørsmål

- Vil du ha lærer for 6×6 med samme standardverdier som i 5×5 (25 % og 50 %), eller starte lavere (10 %) til vi har sett fartstallet?
