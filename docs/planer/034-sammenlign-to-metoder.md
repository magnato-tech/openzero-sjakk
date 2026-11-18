# Plan 034: Velg læremetode, eller kjør to metoder mot hverandre med duell til slutt

**Status:** Trinn 1 (motor) og 1b (fire valg i kort 8) bygget 18.11.2026, ikke prøvd med ekte trening. Samtidig kjøring i arbeidertråd (trinn 2) ikke bygget
**Dato:** 18. november 2026
**Gjelder:** 5×5-laben først (`NeuralTrainingLabView.tsx`, `trainerCore.ts`, `checkpointStore.ts`, `labTournamentBots.ts`), og en ny sammenligningsmodul. 6×6 tas etter at plan 033 er ferdig og vi har sett at 5×5 fungerer.

## Hva du ønsker

Tre læremetoder finnes nå: **Som i dag**, **D1 som lærer (alle generasjoner)** og **D1 som lærer hver N. generasjon**. Du vil:
1. Velge den metoden du foretrekker, og
2. eventuelt kjøre **to metoder samtidig** fra samme startbot, og etter en time ta en **duell** med beste og siste generasjon (gjøres manuelt i Duell).
Kan de kjøres helt samtidig, er det best. Hvis ikke: 5 minutter om gangen på hver.

## Avgrenset 18.11.2026: fire valg i kort 8 «Læremodus»

Etter din beskjed bygges dette ut som **fire valg i det eksisterende kortet «Læremodus»**, ikke som et nytt kort øverst:

| Valg | Betyr |
|---|---|
| Som i dag | Én metode |
| D1 som lærer, alle generasjoner | Én metode |
| D1 som lærer hver N. generasjon | Én metode |
| **A/B-test** | To løp fra samme startbot. **A = Som i dag** (normal), **B = en av lærermetodene** (du velger «alle generasjoner» eller «hver N.», med N, andel og vekt). |

Varigheten styres av det eksisterende kortet «Hvor lenge skal treningen gå?». Duellen kjøres manuelt i Duell. Kjøring av de to løpene: først annenhver 5. minutt (trinn 1), deretter samtidig i arbeidertråd (trinn 2). Serie B får egne generasjonsnavn med suffikset «B» (for eksempel M119B) slik at lagringsnøklene ikke kolliderer med serie A.

## Slik ser det ut i laben

Nytt kort øverst i «Konfigurer treningen»: **Hva vil du gjøre?**

| Valg | Betyr |
|---|---|
| **Én metode** (standard) | Som i dag, med de tre metodene i «Læremodus» |
| **Sammenlign to metoder** | Velg metode for **Løp A** og **Løp B** (de tre metodene, eller samme metode med ulike innstillinger). Begge starter fra samme startbot og samme første motstander |

Når «Sammenlign to metoder» er valgt, vises:
- **Kjøring:** «Samtidig» (hvis det går) eller «Annenhver 5 minutter». Tallet 5 kan endres.
- **Tid:** bruker det eksisterende kortet «Hvor lenge skal treningen gå?» (for eksempel «I 1 time»). Ingen eget tidsfelt. Begge løpene stopper når tiden er ute.

## Kjøring: samtidig, med reserve

Maskinen din har 20 kjerner og 16 GB (målt), så ekte samtidig kjøring er mulig. Nettleseren regner imidlertid på én tråd, så det krever arbeidertråder (Web Workers).

### Plan A: samtidig
- Løp A kjører som i dag i hovedtråden. **Løp B kjører i en egen arbeidertråd** uten skjermbilde (bare tall: partier, generasjon, seiersandel, tid), med egen treningstilstand.
- Begge løp får hele sin egen kjerne, så en time er en time for begge.
- Finnes ikke arbeidertråder (eller feiler oppstart), faller laben tilbake til plan B og sier fra.

### Plan B: annenhver 5 minutter
- Én trener om gangen, en etter en. Hver 5. minutt lagres tilstanden til det løpet som stoppes, og det andre fortsetter der det slapp.
- Hvert løp får halvparten av klokketiden. Dette sies tydelig i resultatet («effektiv tid per løp»).

Anbefaling: bygge plan B først (liten og trygg, nødvendig som reserve), og deretter plan A på samme datamodell.

## Hva som skiller de to løpene

- **Egen tilstand:** hvert løp får egne lagringsnøkler (`checkpoint_run_A_*` og `checkpoint_run_B_*`, i tillegg til de vanlige for «Én metode»). Dagens `checkpoint_current` røres ikke i sammenligningsmodus.
- **Egne generasjoner:** botene i løp A og B får merkelapp **serie A / serie B** og kan skilles i listene. Navn: `5M119·A`, `5M119·B` (vises med serie-merke, ingen endring i dagens navn).
- **Egen logg per generasjon:** metode, klokketid, partier og seiersandel (fra plan 028).
- Treningsloggen viser begge løpene side om side: generasjon, partier, tid og siste seiersandel.

## Duellen: manuelt i Duell (endret 18.11.2026)

Duellen kjøres av deg selv i Duell-fanen. Laben spiller ingen dueller automatisk.

- Når tiden fra «Hvor lenge skal treningen gå?» er ute, stopper begge løpene, og laben viser en kort oppsummering per løp: metode, klokketid, partier, antall generasjoner og **siste** generasjon (navn og merke A/B).
- Botene fra begge løp ligger i botlisten med merke **serie A / serie B**, så du enkelt finner dem i Duell (filter på serie) og setter for eksempel siste A mot siste B, eller beste mot siste i samme serie.
- Oppsummeringen har knappen **«Åpne Duell med siste A og siste B»** som fyller inn bot A og bot B i Duell. Resten (antall partier, brett, visning) velger du som vanlig.
- Duell endrer ingen rating og lagrer ingenting, som i dag.
- Tips til målingen (ikke bygget): Duell bruker samme lille variasjon i partiene som resten av appen, så resultatene bør leses med forsiktighet til vi har sett på åpningsvariasjon (egen sak).

## Det som ikke endres
- «Én metode» fungerer som i dag.
- Standardvalg, navn og lagring for vanlig trening.
- Karusellen og ratingene (duellen endrer ingen rating, som i Duell).

## Slik bygges og kontrolleres det (i to oppdrag, plan B først)
1. **Datamodell og sammenligningsløp (plan B):** to treningstilstander med egne lagringsnøkler, en styring som bytter hvert N. minutt, serie-merker, logg. Tester i skript: standard uendret; to løp med simulert klokke bytter riktig; hvert løp kan gjenopptas; ingen blanding av generasjoner mellom løp.
2. **Oppsummering og snarvei til Duell:** oppsummering per løp og knappen som åpner Duell med siste A og siste B, serie-filter i Duell. Tester i skript.
3. **Skjermbildet:** kortet «Hva vil du gjøre?», løpsvalg, kjøring, tid, fremdrift for begge løp og resultat.
4. **Samtidig kjøring (plan A):** arbeidertråd for løp B, melding om fremdrift, fallback til plan B. Tester i skript for meldingsprotokollen og i nettleser (kort kjøring) at løpene går samtidig.
5. Typesjekk og bygg ved hvert trinn, og kontroll i nettleser på en kopi (ikke din database).
6. Jeg viser deg resultatet. Commit og push etter ditt ja.

## Risiko
- Dette er den største endringen i laben så langt (to treningstilstander, serie-merker, arbeidertråd). Derfor leveres det i trinn, og hvert trinn kan stoppes uten at «Én metode» er endret.
- To løp samtidig bruker dobbelt minne. Planen bygger på slank lagring (plan 029). Før plan A måles minnebruken med to løp.
- Botlisten får serie-merker (A/B) som må ignoreres av kode som går på `M\d+`-navn (mange steder bruker `mTag`). Det kartlegges først, og navneskjemaet justeres om noe knekker.
- Jeg har ikke målt om lærer eller tid gir bedre botter. Forsøket skal avgjøre det.

## Spørsmål
- Ingen åpne spørsmål. Tiden styres av det eksisterende varighetskortet.
