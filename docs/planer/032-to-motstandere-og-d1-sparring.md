# Plan 032: To motstandere (siste versjon + 10 bak) og D1-sparring hver 10. generasjon

**Status:** Utkast 18.11.2026, ikke bygget
**Dato:** 18. november 2026
**Gjelder:** 5×5-laben: `trainerCore.ts` (valg av motstander per parti, måling mot to motstandere, sparringsgenerasjon), `teacherOptions.ts` (nye valg), `NeuralTrainingLabView.tsx` / `TrainingModeCards.tsx` (valg og kort). Standard er dagens oppførsel. 6×6 og 8×8 tas senere.

## Bakgrunn

I dag trener kandidaten mot én frossen motstander (forrige generasjon) og blir ny bot ved 60 % av 100 avgjorte partier. Partiene mot én motstander er nesten like hverandre, og vi har ingen sikring mot at en ny bot er blitt dårligere mot eldre botter. Du foreslo en liten «liga»: siste versjon og en modell 10 generasjoner bak. For hver tiende generasjon kan kandidaten i tillegg få sparre mot en D1-bot, med bare 5 minutter.

## Valg 1: Motstandere (ny boks «Motstandere» i «Konfigurer treningen»)

| Valg | Betyr |
|---|---|
| **Én motstander** (standard) | Som i dag: siste frosne versjon |
| **Siste versjon + en eldre** | Treningspartiene trekker motstander tilfeldig: siste versjon og en generasjon som er N bak (standard N = 10) |

Innstillinger når «Siste versjon + en eldre» er valgt:
- **Generasjoner bak:** standard 10 (laveste 2). Den eldre motstanderen flytter seg med, så den alltid er nåværende minus N. Finnes ikke en slik generasjon (tidlig i serien), brukes den eldste som finnes, og er det bare én, brukes én motstander.
- **Andel partier mot den eldre:** standard 25 %. Partier mot en klart svakere motstander lærer kandidaten mindre, så de skal ikke være halvparten.
- **Krav mot den eldre:** minst 60 % (standard), regnet i en egen liten måleblokk (30–40 avgjorte partier). Det er et sikkerhetsnett og er sjelden strengt.

### Opprykk (ved seiersandel)
- Hovedkravet er som i dag: **minst 60 % av 100 avgjorte partier mot siste versjon**.
- I tillegg kreves minst 60 % mot den eldre (liten måleblokk). Oppfylles bare det første, venter treneren på det andre uten å stoppe treningen.
- Ved opprykk rykker begge motstanderne opp ett steg.
- I tidsmodus (plan 028) er det ingen krav. Seiersandel mot begge vises som informasjon.

### Måling og logg
- Hver lagret generasjon får i metadata: `opponents` (ref-id for siste og eldre), `winRateVsLatest`, `winRateVsOlder` og antall partier mot hver.
- Det er derfor fire serier i forsøket (A vanlig, B lærer, C tid, D lærer hver 10.) pluss **E: to motstandere**.

## Valg 2: D1-sparring hver N. generasjon (valgfritt tillegg)

| Valg | Betyr |
|---|---|
| **Ingen** (standard) | Ingen sparring |
| **D1-sparring hver N. generasjon** (N standard 10) | I hver N. generasjon spiller kandidaten (D0) mot **D1 av siste versjon** i stedet for D0-motstanderne. Generasjonen varer en fast tid, standard **5 minutter**, uten krav om seiersandel. |

- D1 av siste versjon er ca. 170 rating sterkere enn en D0-bot (målt tidligere), så kandidaten taper de fleste partiene. Det er sparring, ikke en test.
- Sparringsgenerasjonen er en **tidsgenerasjon**: den fryses som ny bot etter 5 minutter uansett resultat, får merkelappen «D1-sparring» og logger klokketid, partier og seiersandel mot D1.
- Kandidat og motstander har her **ulik dybde** (D0 mot D1). Reglen «samme D» gjelder derfor ikke i denne generasjonen. Kravet om 60 % gjelder aldri her, ellers ville det aldri bli oppfylt.
- De andre generasjonene (som ikke er sparring) går som vanlig: én eller to motstandere og 60 %-krav.
- Kan kombineres med lærer (plan 028), men de er **to separate tilvalg**, og i forsøket kjører vi dem i hver sin serie.
- D1 er tregere (anslått 1,6 til 2,7 ganger per parti på 5×5), så 5 minutter gir færre partier enn en vanlig generasjon. Tidslogg og antall partier lagres.

## Det som ikke endres
- Standardoppførsel, 60 %-kravet i vanlig modus, navn og lagring av bot.
- Eksport til AvaChess og 6×6/8×8-lab.
- Lærer og tidsgenerasjon fra plan 028 (valgene ligger side om side).

## Slik bygges og kontrolleres det
1. Haiku-agent får et presist oppdrag: motstandervalg per parti, to målinger (hovedblokk og liten blokk mot eldre), opprykkskrav, sparringsgenerasjon, metadata og valg i laben.
2. Tester i skript: standard bit-identisk med fasit laget før endringen; med to motstandere trekkes den eldre i riktig andel (innenfor feilmargin), «generasjoner bak» følger med ved opprykk, opprykk krever begge målinger, tidlig i serien faller den tilbake til én motstander; sparringsgenerasjon fryses etter 5 minutter (injisert klokke), spiller D0 mot D1 og krever ikke seiersandel.
3. Typesjekk og bygg.
4. Kort kontroll i nettleser på en kopi (ikke din database): valgene vises og sendes til treneren.
5. Jeg viser deg valgene. Commit og push etter ditt ja.

## Risiko og åpne spørsmål
- Ikke målt om to motstandere eller D1-sparring gir bedre botter. Det avgjøres av forsøket (serie E og en egen sparringsserie).
- 40 ekstra avgjorte partier per måleblokk gjør blokken ca. 30–40 % lengre.
- **Spørsmål:** Skal «5 minutter» for sparringsgenerasjonen være fast (som beskrevet) eller kunne justeres, slik som tiden for lærergenerasjonen?
