# Plan 037: Bedre mål for usikkerhet i duell og turnering

**Status:** Utkast 19.11.2026, ikke bygget. Venter på ditt ja.
**Dato:** 19. november 2026
**Gjelder:** `DuelView.tsx` / `DuelConvergence.tsx` (anslag og grafer), `TournamentView.tsx` og `monrad.ts` (samme metode senere), samt en måleserie i skript. Ingen endring i botene eller treningen.

## Bakgrunn (målt 18.–19.11.2026)

- Dagens usikkerhet: standardfeil fra spredningen i poeng per parti, normal tilnærming, 95 % = ±1,96 standardfeil, omregnet til Elo med −400·log10(1/p − 1). Antar uavhengige partier.
- Gjenskapte 1 000 partier (5M0 mot LTest 5M273, varierte åpninger, 200 halvtrekk):
  - **Åpningslisten sorterte etter første trekk.** De første 400 partiene startet alle med 1. Na3. Ratingforskjellen drev fra −372 (partier 1–100) til −177 (801–900) etter hvilke åpninger som var brukt. Anslagene underveis var skjeve, og det virket som om usikkerheten var for liten (fasiten lå i intervallet bare 57 % av gangene; spredningen mellom blokker var 1,2–2,0 ganger formelen).
  - **Rekkefølgen er nå blandet med fast frø** (`openings5x5.ts`). Samme 1 000 partier: fasiten −278 (−303 til −255), fasiten innenfor intervallet i alle 100 punkter, typisk avvik 19 Elo mot vist ±42, spredning mellom blokker 0,97–1,21 ganger formelen. Med riktig rekkefølge er formelen altså brukbar, litt konservativ.
- Dette er ett par og ett løp. Det beviser ikke at formelen er riktig i andre situasjoner.

## Det vi vil svare på
1. Er det viste 95 %-intervallet riktig kalibrert (dekker det sannheten i omtrent 95 % av tilfellene)? For hvilke antall partier og hvilke styrkeforskjeller?
2. Hvilken metode gir best kalibrerte og smaleste intervaller?
3. Når kan vi med sikkerhet si «minst 60 %» (eller «bedre enn 50 %») mot forrige modell, uten at gjentatte tester gir falske opprykk?

## Metoder som sammenlignes
1. **Dagens** (per parti, normal tilnærming).
2. **Parvis (dobbeltparti) som enhet:** hver åpning spilles to ganger med byttede farger. Summen av poengene til de to partiene (0 til 2) er enheten, og standardfeilen regnes fra variasjonen mellom dobbeltpartiene. Fargefordelen og åpningens fordel kansellerer, så variansen blir normalt mindre enn per parti, men hvis åpningene er forskjellige, fanges det også opp.
3. **Bootstrap over dobbeltpartier:** trekk dobbeltpartier med tilbakelegging mange ganger, regn rating hver gang, og bruk persentilene (2,5 % og 97,5 %). Ingen normalantakelse, og håndterer score nær 0 og 100 % uten at Elo-omregningen blåser opp.
4. **Wilson / Bayes (Beta) på seiersandelen** for kravet «minst 60 %», med remis delt ut som halve seire eller holdt utenfor, for å se hva som skjer med avgjorte partier alene.
5. **Trinomial modell** (seier, remis, tap) som bruker de faktiske remisandelene, for en mer riktig varians enn «poeng per parti».

## Måleserie (skript, ingenting lagres)
- **Par:** 5M273 mot 5M0 (stor forskjell, score ca. 83 %), 5M273 mot 5M129L (nesten lik, ca. 50 %), og 5M129L mot 5M140L (lik, to L-botter). Eventuelt et par med 60 % score for å teste «minst 60 %».
- **Fasit:** én lang referansekjøring per par med full runde over alle 3 232 åpninger, begge farger (6 464 partier), D0 mot D0, 200 halvtrekk. Hver åpning får samme vekt, så åpningsvalg gir ikke feil i fasiten.
- **Replikater:** 100 uavhengige kjøringer per par og størrelse (20, 50, 100, 200, 500 og 1 000 partier). Hver kjøring bruker en annen delmengde og rekkefølge av åpningene (frø), og regner intervall med hver metode.
- **Resultat:** for hver metode og størrelse: andel kjøringer der fasiten ligger innenfor intervallet (skal være ca. 95 %), gjennomsnittlig bredde, og typisk feil. Vi velger metoden som er kalibrert og smalest.
- **Tid:** referansene ca. 20 minutter totalt, replikatene ca. 30 minutter totalt med fire prosesser samtidig. Settes i gang i bakgrunnen.

## Opprykkskravet («minst 60 % mot forrige modell»)
- Beregner hvor mange avgjorte partier og hvor høy andel som trengs for å være 95 % sikker, med faktoren fra målingen (kalibrert spredning) og uten.
- Tar hensyn til **gjentatte tester**: en kandidat testes blokk etter blokk. Vi sammenligner tre regler: fast terskel (dagens), to blokker på rad, og sekvensiell test med justert terskel (alfa-forbruk) som stopper tidlig ved klart resultat.
- Vi simulerer reglene på målingene fra måleserien for å se andelen falske opprykk for like gode botter og andelen sanne opprykk for botter som er +35 og +70 Elo bedre.

## Hva bygges i appen etterpå
1. Duell og Turnering bytter til den valgte metoden (anslag og grafer). Den gamle formelen beholdes bak et valg til sammenligning.
2. Boksen «Usikkerhet fra blokker» i Duell: spredning mellom blokker på 10 dobbeltpartier mot formelens forventning, kalibrert faktor, og tabell for 10, 100 og 1 000 dobbeltpartier.
3. En tabell «Slik leser du usikkerheten» med antall partier som trengs for en gitt forskjell (±35, ±14 Elo) og et gitt konfidensnivå.
4. Monrad og Turnering beregner standardfeil på samme måte.

## Det som ikke endres
- Botene, treningen, ratinger som er lagret, og 60 %-kravet i treningen (det justeres først etter at målingen er gjort, i plan 036).

## Slik kontrolleres det
- Skripttest på kjente tilfeller: en jevn bot (50 %) skal gi intervall som dekker 0 i ca. 95 % av replikatene. En rigget bot (80 %) skal dekke sin kjente rating.
- Metodene sammenlignes på de samme replikatene, så forskjellene ikke skyldes ulike partier.
- Resultatene og valgt metode legges i en egen resultatfil i `docs/`. Commit og push først etter ditt ja.

## Spørsmål
- Skal vi velge den smaleste kalibrerte metoden automatisk, eller vil du se sammenligningen før noe byttes i appen?
- Er de tre parene riktige, eller vil du ha andre (f.eks. 5M157 mot 5M118)?
