# Plan 028: Treningslab 2.0: D1 som lærer og tid per generasjon

**Status:** Godkjent 18.11.2026. Bygget (trener og valg i 5×5-laben), ikke prøvd i trening i nettleser
**Dato:** 18. november 2026
**Gjelder:** 5×5-laben først: `trainerCore.ts` (læring), erfaringsminnet, `NeuralTrainingLabView.tsx` (valg). 6×6 og 8×8 tas i en senere plan. Ingen endring i dagens oppførsel med mindre du slår valgene på.

## Bakgrunn

Vi har målt at en bot som ser ett halvtrekk lenger frem (D1) er omtrent 170 ratingpoeng bedre enn samme bot på D0. Det tilsvarer 7 til 12 generasjoner med trening. Ideen: la D1-versjonen av forrige generasjon være **lærer** for kandidaten, slik at kandidaten lærer en skarpere vurdering av stillinger enn den ellers ville gjort av egen kraft. Kandidaten og motstanderen spiller fortsatt D0 mot D0. Du vil også kunne la en generasjon vare en fast **tid** i stedet for å vente på 60 % seiere.

## To nye valg i «Konfigurer treningen»

Begge er valg i dagens lab. Standard er dagens oppførsel.

### 1. Læremodus

| Valg | Betyr |
|---|---|
| **Som i dag** (standard) | Kandidaten lærer av egne vurderinger (TD(0)) og av resultatet |
| **D1 som lærer** | I tillegg lærer kandidaten av hva D1-versjonen av den frosne motstanderen (forrige generasjon) mener om stillingen |
| **D1 som lærer hver N. generasjon** (N standard 10) | Som «D1 som lærer», men bare i hver N. generasjon (den 10., 20. …). De andre generasjonene lærer som i dag. Lærergenerasjonen kan ha egen lengde (standard 5 min) |

Når «D1 som lærer» er valgt, kommer to innstillinger:
- **Andel stillinger med lærer** (standard 25 %): lærerens vurdering regnes bare ut for en del av stillingene, siden den er dyr.
- **Lærerens vekt** (standard 50 %): hvor mye målverdien hentes fra læreren i forhold til dagens regel. 0 % er som i dag, 100 % er bare læreren.

### 2. Ny generasjon

| Valg | Betyr |
|---|---|
| **Ved seiersandel** (standard) | Som i dag: kandidaten blir ny bot ved 60 % av 100 avgjorte partier |
| **Etter tid** | Kandidaten fryses som ny bot hver N. minutt, uansett resultat. Hurtigvalg 2 og 5 minutter, og eget tall |

- I tidsmodus er det **ingen 60 %-krav**. Hver generasjon lagres som en egen bot og blir neste motstander (og lærer).
- Seiersandelen mot motstanderen vises fortsatt som informasjon underveis (ingen styring).
- Hver generasjon heter som vanlig (5M37, 5M38 …) og får en merkelapp «tidsgenerasjon 2 min» og «D1-lærer» i navnet og på detaljsiden.
- Kombineres med varigheten fra plan 018 («I 2 timer»): 2 timer med 2 minutter per generasjon gir 60 generasjoner.
- De to valgene er uavhengige. Tid alene (uten lærer) er en egnet kontrollserie.

## Slik virker læreren

- Læreren er **D1 av den frosne motstanderen** (forrige generasjon): for en stilling prøver den alle trekkene til den som skal trekke, og for hvert av dem alle svarene, og tar verdien av beste trekk mot motpartens beste svar. Matt og remis telles som i D1 i dag.
- Lærerens vurdering regnes ut **når en overgang legges i erfaringsminnet** (da kjenner vi stillingen og kan lage trekkene), og lagres sammen med overgangen som en ekstra målverdi. Minnet blir dermed litt større per overgang.
- Ved et treningssteg brukes den lagrede målverdien for overganger som har en: målet er `(1 − vekt) · dagens mål + vekt · lærerens verdi`. Overganger uten lærerverdi bruker dagens mål.
- Når en ny generasjon fryses, lages neste lærer av den nye generasjonen. Læreren er dermed alltid «eleven pluss ett halvtrekk», og eleven kan bli bedre enn forrige lærer.
- Ikke aktuelt: lærerverdi for 6×6 og 8×8 (egen plan).

## Fart og risiko

- Å regne lærerverdi for én stilling tar omtrent 400 nettverksvurderinger i stedet for 1. Med 25 % av stillingene blir et treningsparti anslagsvis **5 til 10 ganger tregere**. Jeg måler faktisk tid før jeg viser deg noe.
- Kort sagt rekker en tidsgenerasjon med lærer færre partier enn en uten. Forsøket måler om kvaliteten per tid likevel er bedre.
- Tid uten kvalitetskrav kan gi generasjoner som er dårligere enn forrige. Alle generasjoner lagres, så vi kan måle etterpå og velge ut de beste.
- Valgfritt **fremgangsvarsel** (avkrysning, av som standard): hvert 10. minutt spilles 40 raske partier mellom nyeste generasjon og generasjonen 10 tilbake, og en gul advarsel vises hvis nyeste får under 45 %. Treningen stopper ikke.

## Forsøket (hva vi gjør etterpå)

Ikke en del av byggingen, men bakgrunnen for valgene:
1. Samme startbot (for eksempel 5M35), to eller tre serier, like lang klokketid (for eksempel 2 timer):
   - **A:** som i dag.
   - **B:** tid (2 min) + D1 som lærer.
   - **C:** bare tid (2 min), som kontroll.
2. Målt etterpå med Duell og ratingsystemet: sluttbotene mot hverandre og mot faste referanser (5M26, 5M33), og hver 5. generasjon for å se kurven.

## Forsøket: rettferdig sammenligning (lagt til 18.11.2026)

- **Lengde på en generasjon med lærer:** læreren gjør partiene tregere (anslått 5–10 ganger). For at en lærergenerasjon skal få like mange partier som en vanlig generasjon, settes tiden til fartsfaktoren (målt i oppdrag A) ganger 2 minutter, altså omtrent **10–20 minutter**. Faktoren måles før forsøket starter, og tiden settes deretter.
- **To sammenligninger, begge rapporteres:**
  1. **Per parti** (like mange partier): lærer-generasjon n mot vanlig generasjon n. Viser om læreren gjør hvert parti mer verdt.
  2. **Per klokketime** (like lang tid, for eksempel 2 timer): her har den vanlige serien omtrent 10 ganger så mange generasjoner. Dette er den sammenligningen som avgjør om lærer-modus lønner seg.
- **Kravet for å lønne seg:** effekten må tilsvare minst **10 vanlige generasjoner per lærergenerasjon**, ellers er den vanlige serien like god eller bedre for tiden den bruker. Dette måles slik: sluttboten og noen mellomversjoner rates mot den vanlige seriens lagrede generasjoner, og vi finner «ekvivalent generasjon» (hvilken vanlig generasjon som har samme rating). Lærer-serien lønner seg hvis den etter lik klokketid ligger på eller over den vanlige seriens sluttbot.
- **Hovedforsøk med 5 minutter per generasjon (valgt 18.11.2026):** kandidaten forventes å nærme seg lærerens nivå, så en lærergenerasjon trenger ikke like mange partier som en vanlig. Det er et veddemål vi tester. Serier: **A** vanlig, **B** lærer med 5 minutter per generasjon (hovedforsøk), **C** bare tid (2 minutter, kontroll), og eventuelt **B′** lærer med 10–20 minutter (like mange partier som en vanlig generasjon) hvis B ikke er overbevisende.
- **Slik måler vi om kandidaten nærmer seg læreren:** etter forsøket lar vi hver generasjon (D0) spille mot D1 av forrige generasjon. Skår på 50 % betyr at den har tatt igjen læreren fullt ut. Skår på 36 % er omtrent som dagens situasjon uten lærer. Viser kurven noe midt imellom, er lærer-effekten reell, men delvis.
- **Serie D (kombo, lagt til 18.11.2026):** tid 2 minutter per generasjon, lærer bare i hver 10. generasjon (5 minutter). Koster omtrent 15 % ekstra tid mot ren tid (23 mot 20 minutter per 10 generasjoner). Serien sammenlignes med A, B og C ved lik klokketid.
- **Tidslogg:** hver generasjon lagrer klokketid brukt, antall partier og om læreren var på (metadata). Etterpå regnes rating per time ut per serie, slik at vi i en turnering kan avgjøre om lærerens ekstra tid lønner seg.
- **Beslutningsregel (satt før tallene):** faktor 10 eller mer per parti: lærer lønner seg. 3–5: reell effekt, men vanlig serie vinner på tid, prøv billigere lærer (10 % av stillingene) eller kombo. Under 2: bare tidsgenerasjon beholdes.
- Resultatet står i rapporten med tall, uavhengig av om det blir bra eller dårlig.

## Det som ikke endres

- Standard oppførsel, kravene for «Som i dag», navn og lagring av bot.
- Kandidat og motstander spiller fortsatt samme D (D0).
- Eksport til AvaChess og 6×6/8×8-lab.

## Slik bygges og kontrolleres det

1. Haiku-agent får et presist oppdrag: lærerfunksjonen, utvidet erfaringsminne, tidsgenerasjon og valg i laben.
2. Tester i skript: lærerverdien stemmer med D1-trekkvelgeren for et sett stillinger, minnet virker med og uten lærer, standardmodus gir **nøyaktig samme læring som før** (samme seed gir samme vekter), tidsgenerasjon fryser og lagrer riktig antall generasjoner, og måling av tid per parti med og uten lærer.
3. Typesjekk og bygg.
4. Kort kontroll i nettleseren (2 minutter, uten å røre botene dine, med nye testbotter fjernet etterpå).
5. Jeg viser deg fartstallene og labkortet på samme adresse som du bruker.
6. Commit og push etter ditt ja.

## Spørsmål

- Er 25 % av stillingene og 50 % vekt riktige standardverdier, eller vil du starte med 100 % lærer på alle stillinger for å se maksimal effekt (men tregere)?
