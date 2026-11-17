# Plan 017: Ratingløp som kan gå nesten i det uendelige

**Status:** Utkast 3 (17.11.2026). Regnemotoren (oppdrag A) er bygget og testet (`src/neuralLab/ratingEngine.ts`), ikke committet. Simulering er ikke kjørt (venter på at du ber om det), og fanen (oppdrag B) er ikke bygget. Erstatter utkast 1 og 2 og plan 015 (som ikke bygges)
**Dato:** 17. november 2026
**Gjelder:** ny «Ratingløp»-fane i Turnering, ny logikk i `ratingEngine.ts`, partilogg i egen lagringsnøkkel, publisering av rating til bottene per brett

## Problem

Vanlig turnering gir sekvensiell Elo som avhenger av startverdiene og rekkefølgen. Etter få partier er rangeringen preget av anslag, og anslagene fra 5×5 er for høye på 8×8. Vi vil ha ekte rating, uten å spille alle mot alle (93 botter gir 4 278 par), og uten å måtte passe på løpet.

## Grunnideen

Et løp som går i en **fast syklus** og kan stå i timevis eller over natten:

1. **Ekstern turnering:** 8 botter, alle mot alle, med **minst to barnebotter (fast på 100)** og representanter fra alle kategoriene. Det knytter kategoriene til ankeret.
2. **Interne turneringer, én eller flere per kategori:** 8 botter fra **samme kategori**, der **representantene fra den eksterne turneringen er faste punkter** (som barnebottene var). Resten av gruppen kalibreres mot dem.
3. Så **ekstern turnering igjen**, og slik videre.

## Alle starter uten rating

For at målingen skal bli ren, **starter alle botter uten rating** i et nytt løp. Bare barnebottene har rating, og den er fast **100**.

- **Gamle ratinger, foreløpige anslag og startverdier brukes ikke** i løpet: ikke til trekning, ikke til å dele inn nivåer og ikke som startpunkt for regningen. Nivåbåndene bestemmes bare av generasjon i kategorien.
- Alle botter som kan spille brettet (også de som allerede har en rating) er med og trekkes på lik linje. Alle ratinger i løpet kommer fra partiene i løpet og ankerne.
- Et nytt løp starter med **tom partilogg**. «Fortsett løp» bruker loggen fra forrige løp på samme brett.
- Eksisterende ratinger på botene røres ikke av selve løpet. De byttes først ut når du publiserer (se «Publisering»).

## Syklusen i detalj

### Kategorier

| Kategori | Botter i dag |
|---|---|
| 5M-D0 | omtrent 38 |
| 5M-D1 | 8 |
| 6M | 24 |
| 8M | 17 |
| Anker | 6 barnebotter, fast på 100 |

Innen hver kategori ordnes botene etter **generasjon** og deles i tre **nivåbånd** (lavt, midt, høyt).

### Ekstern turnering (alltid først)

8 plasser:
- **Minst 2 barnebotter** (anker). Standard er 2.
- **6 representanter** fra kategoriene, fordelt i denne rekkefølgen: **først 2 barnebotter, så 1 fra hver kategori** (5M-D0, 5M-D1, 6M, 8M), **og til slutt fordeles plassene som er igjen på de største kategoriene** (i dag 5M-D0 og 6M får en andre representant). Alle kategorier får altså alltid sin plass før de største får flere. Representantene spres over nivåbåndene.
- **Første ekstern turnering** henter representanter fra lavt og midt nivåbånd, så kampene mot ankerne blir jevne. Den gjentas med de samme representantene til kravet om brohoder (±50) er nådd (se «Brohoder»).
- Ved senere eksterne turneringer er **omtrent halvparten gjengangere** (de som er brohoder fra før, slik at de får flere partier og blir mer presise) og halvparten **nye** (for å utvide dekningen). Valget er tilfeldig, vektet mot botter med færrest partier eller størst usikkerhet.
- Alle 8 spiller alle (hvit og svart, 56 partier).

### Brohoder (faste punkter)

Representantene som har spilt ekstern turnering og er knyttet til ankeret via partier, blir **brohoder** for sin kategori. Et brohode regnes som **fast punkt** når ratingen er sikker nok: **usikkerhet på høyst ±50 Elo** (og minst 40 partier). Kravet er strengt med vilje: alle andre i kategorien kalibreres mot brohodet, så en upresis brohode-rating blir en upresis kategori.

**Konsekvens: ekstern fase gjentas til kravet er nådd (avklart 17.11.2026).** Det trengs omtrent 50–80 partier per brohode for å nå ±50, og en ekstern turnering gir bare 14 per representant. Derfor:
- **Etter første ekstern turnering spilles ekstern turnering igjen og igjen med de samme representantene** (gjengangerne) til hver kategori har minst ett brohode på ±50 eller bedre. Først da starter de interne turneringene.
- Representanter som ikke er nådd kravet, trekkes først igjen (og samme barnebotter fortsetter). Nye representanter tas bare inn når kategorien ikke har noen kandidater igjen, eller når den allerede har brohoder.
- Tak: høyst 8 ekstern-runder på rad. Er kravet fortsatt ikke nådd for en kategori (for eksempel fordi resultatene er så ensidige at usikkerheten ikke synker), brukes representanten med lavest usikkerhet og løpet viser en melding om det.
- Etter at alle kategoriene har brohoder, går løpet i den vanlige syklusen (ekstern, interne). Senere eksterne turneringer tar med både brohoder (for å holde koblingen) og nye representanter. De nye trenger ikke nå ±50 før de brukes, siden de gamle brohodene dekker kategorien.

### Intern turnering

8 plasser fra **én kategori**:
- **2 brohoder** (1 hvis bare ett finnes) som er **faste punkter**: de har nettopp spilt ekstern turnering, og ratingen deres **holdes fast på verdien fra de eksterne partiene og endres ikke av noen interne partier**. Hele poenget er at de andre kalibreres etter dem.
- **6 andre** fra kategorien, like mange fra hvert nivåbånd, tilfeldig vektet mot botter med færrest partier eller størst usikkerhet.
- Alle 8 spiller alle (56 partier). De 6 andre får rating fra alle partiene sine mot brohodene og mot hverandre, og er dermed knyttet til ankeret via brohodene.
- **En kategori som ikke har noe fast punkt ennå**, trekkes ikke til intern turnering. Den får først med en representant i neste eksterne turnering.

### Rekkefølge

```
E → I(5M-D0) → I(5M-D1) → I(6M) → I(8M) → E → I(…) → …
```

En **syklus** er én ekstern og én eller flere interne per kategori. Store kategorier får flere interne per syklus i forhold til størrelse (standard: 1 per 16 botter, minst 1): 5M-D0 to, 5M-D1 én, 6M to, 8M én. Antallet kan stilles.

## Rating: regnet ut av alle partiene samtidig

- Alle partiresultater logges. Etter hver turnering regnes rating om for alle botter fra hele loggen (maksimum sannsynlighet, Elo-modell, 400-skala), med barnebottene fast på 100.
- **Brohoder holdes som faste punkter i de interne partiene:** et brohodes egen rating bestemmes bare av de eksterne partiene og ankerne. Interne partier bidrar bare til de **andre** botenes rating. Det hindrer at ratingen til et brohode driver rundt i en liten gruppe.
- Hver bot får **usikkerhet (± Elo)** fra antall partier og hvem den har møtt.
- Botter som ikke henger sammen med ankeret via partier får ingen rating før de gjør det.
- Botter med 0 % eller 100 % får en forsiktig rating (et lite tillegg av uavgjorte), så ratingen ikke blir uendelig før de har møtt noen nærmere.
- En bot regnes som **målt** når den har **minst 20 partier**, usikkerhet på **høyst ±40 Elo** og henger sammen med ankeret.

## Ta vare på alle partiresultater (nytt, venter på godkjenning)

**Slik er det i dag:** turneringer og duell lagrer **ikke** hvem som slo hvem. Bare botens rating og antall partier lagres. De gamle resultatene mellom bot-par på 8×8 finnes derfor ikke, og kan ikke hentes tilbake. (Ratingene som står der er sluttprodukter av disse partiene, og blandes ikke inn, siden alle skal starte uten rating.)

**Fra nå av tar vi vare på dem:**
- **Alle ferdige 8×8-turneringer** (vanlig Turnering) og **alle 8×8-duellene** legger resultatene sine inn i **samme partilogg** som ratingløpet bruker (per bot-par og farge: seire, remis, tap). Tap av en bot i en vanlig turnering er like god informasjon som et parti i ratingløpet.
- Loggen er per brett. Vanlige turneringer og duell behandles som vanlige partier (ingen faste punkter).
- **Bot-identitet:** hver bot identifiseres med id og vektsum (checksum), så et parti mot en bot som senere er endret eller byttet ikke blandes med den nye versjonen.
- **Kobling til resten:** botene i vanlige turneringer og duell knyttes til ankeret via ratingløpets partier og barnebottene, så resultatene bidrar i regningen så snart de henger sammen med ankeret.
- **Samme regel for tap og feil:** et avbrutt parti telles ikke. Barnebotter og alle andre går inn med faktisk resultat.
- I Ratingløp vises hvor mange partier som kommer fra ratingløpet, vanlige turneringer og duell. Loggen kan nullstilles (med bekreftelse) hvis du vil starte på nytt.
- En turnering som står i gang når endringen kommer inn, er ikke fanget (den lever bare i siden). Den må spilles på nytt, eller vi kan legge inn et valg om å fange en pågående turnering hvis du ber om det.

Dette bygges i oppdrag B sammen med fanen, siden det trenger loggen og hentepunktene i Turnering og Duell.

## Interpolering innen kategori

For botter som ikke er målt:
- En **glatt kurve** (lokal kjerneregresjon vektet etter usikkerhet) gjennom de målte botene i kategorien mot generasjon. Kurven er ikke tvunget til å stige og kan flate ut eller synke litt.
- Umålte botter får rating fra kurven, merket «anslått» med større usikkerhet (minst ±60).
- Interpolering brukes bare **innen kategori**. Mellom kategoriene er det de eksterne turneringene som gir forholdet.

## Kjøring nesten i det uendelige

Kontroller i «Ratingløp»:
- **Brett** (8×8 først; 5×5 og 6×6 bruker samme motor senere).
- **Kjør:** kontinuerlig til du stopper · et antall turneringer · en tidsperiode (for eksempel til klokken 07:00 eller i 8 timer).
- **Hviletid mellom turneringer** (standard 0), så maskinen kan brukes til annet.
- **Start, Pause, Fortsett, Stopp.** Pause og stopp venter til pågående parti er ferdig.
- **Fortsett automatisk ved oppstart** (avkrysning, av som standard): hvis siden lastes på nytt, tas løpet opp igjen fra loggen.

For at løpet skal tåle å stå lenge:
- **Partiloggen** lagres fortløpende i en egen nøkkel i nettleserens database (ikke i botlisten), og **komprimeres**: gamle partier slås sammen til telling per bot-par og farge (seire, remis, tap), så størrelsen ikke vokser med antall partier, bare med antall par.
- **Nye botter** som trenes underveis tas med automatisk (de trekkes oftere fordi de har få partier). Slettede botter fjernes fra trekningen.
- En feil i ett parti stopper ikke løpet: partiet logges som feil, hoppes over, og løpet fortsetter. Etter 5 feil på rad pauses løpet med en melding.
- Siden må stå åpen og fanen kan ikke være i dvale. Det vises en advarsel, og «ikke bytt fane»-meldingen som i dag.

Underveis vises:
- Fremdrift (turnering nr., sykluser, partier totalt, tid brukt, hvilken type turnering som pågår og kategori).
- **Live tabell:** bot, kategori, nivå, rating ± usikkerhet, partier, målt eller anslått, brohode-merke. Sortering og filter som i botvalg-tabellen.
- **Konvergens:** største usikkerhet blant målte botter, andel målte, og hvor mye rekkefølgen har endret seg siste 5 turneringer. Løpet foreslår stopp når det er stabilt, men fortsetter hvis du ikke stopper det.

## Publisering

- Ratinger lagres **ikke på botene før du trykker «Publiser»**, eller har valgt «publiser automatisk hver N. time» (av som standard) eller «publiser ved stopp».
- **Bare målte ratinger** publiseres som standard. **Anslåtte** publiseres bare hvis du huker av, og merkes da «≈» i Treningsbotter og Turnering.
- Publiserte ratinger skrives til botens rating på dette brettet og partitallet til botens partitall på brettet, med merke «kalibrert» og tidspunkt.
- Lagringen går via samme vei som en vanlig turnering bruker i dag, hentet frisk liste og bare ratingfeltene endres per bot, slik at botter du trener i en annen fane ikke overskrives.
- **De gamle 8×8-ratingene spares ikke** (17.11.2026: de er på en feil skala og skal uansett erstattes). Det er ingen sikkerhetskopi og ingen «behold gammel rating».
- **Publisering erstatter hele 8×8-skalaen:** målte botter får sin nye rating, og alle andre botter (unntatt barnebottene på 100) settes til «ikke målt» på dette brettet. Et varsel viser antall som byttes ut, og du må bekrefte.
- **Knapp «Nullstill 8×8-rating»** i Ratingløp (med bekreftelse): setter alle botters 8×8-rating og 8×8-partitall til «ikke målt» med en gang, uten å vente på første publisering. Gjelder bare 8×8, barnebottene beholder 100, og 5×5 og 6×6 røres ikke. Kan trykkes før første løp.
- Rating på andre brett røres ikke. Barnebottene forblir på 100.

## Tid

Omtrent 20–25 turneringer i timen på 8×8, altså 1 100–1 400 partier. En syklus (1 ekstern og omtrent 6 interne) tar omtrent 20 minutter. Over natten blir det 25–35 sykluser og over 10 000 partier, altså over 100 partier per bot. Å kjøre flere partier samtidig (Web Workers) kan gi 3–4 ganger raskere løp og at det ikke stopper når fanen er skjult, men er en egen plan.

## Barnebottene som anker

Barnebottene er «Kopi av M0», altså hjernen M0 uten trening, og står på 100. Før et løp kontrolleres det at de spiller omtrent likt mot hverandre på brettet (40–60 %). Er de det ikke, varsles det før de brukes.

## Det som ikke endres

- Vanlig turnering, Duell, «Se partiene» og botvalg-tabellen.
- Botene og vektene deres.
- Rating på andre brett, og eksisterende ratinger før du publiserer.

## Slik bygges og kontrolleres det

I tre oppdrag, med stopp og din godkjenning imellom:

1. **A: regnemotoren** (`ratingEngine.ts`): partilogg med komprimering, maksimum sannsynlighet med fast anker og faste punkter, usikkerhet, interpolering, trekning av eksterne og interne turneringer, syklusstyring og stoppkriterier. Med tester.
2. **Simulering (først når du ber om det):** 60 botter med kjent styrke i de samme kategoriene og en ujevn generasjonstrend, barnebotter på 100. Jeg viser hvor mange sykluser som trengs for å treffe de riktige ratingene, snittfeil og største feil, og hvor godt interpoleringen gjetter umålte botter. **Stopp, jeg viser deg tallene** før noe bygges videre.
3. **B: «Ratingløp»-fanen:** kontroller, live tabell, loggen i nettleserens database, pause og fortsett, publisering.
4. Kontroll i nettleseren med Firestore sperret, sikkerhetskopi av botene og et kort løp (1 ekstern og 2–3 interne) på 8×8. Ratingene og loggen fra testen fjernes igjen etterpå, og botene du trener selv røres ikke.
5. Jeg viser deg løpet på localhost:3100.
6. Commit og push etter ditt ja.

## Avklart

- Brohodene er faste punkter i alle interne partier og endrer ikke rating der (17.11.2026).
- 2 barnebotter i hver ekstern turnering er nok (17.11.2026).
- Plassene i den eksterne turneringen fordeles først 2 barnebotter og 1 per kategori, så de største kategoriene. Store kategorier (5M-D0 og 6M) får også 2 interne turneringer per syklus (1 per 16 botter, minst 1), forutsatt at plassene i de interne turneringene rekker til andre enn brohodene (6 av 8 er alltid andre botter).

## Resultat av oppdrag A (17.11.2026)

Regnemotoren er bygget og alle tester går (maksimum sannsynlighet med faste punkter og fast anker, usikkerhet, glatt interpolering, trekning av ekstern og intern turnering, syklusstyring, kompakt partilogg, konvergens og ankerkontroll). 10 000 partier mellom 60 botter gir en logg på omtrent 5 100 oppføringer (525 kB som JSON), og en full omregning tar omtrent 20 ms.

Valg som ble tatt:
- **Rekkefølgen på kategoriene i en syklus** er 5M-D0, 5M-D1, 6M, 8M (som i planen), ikke etter størrelse.
- **Botter uten egne nok partier:** en bot som ikke er målt, men som har egne partier mot ankeret, får et vektet snitt av sin egen rating og kategoriens kurve (jo færre partier, jo mer trekkes den mot kurven). En bot uten forbindelse til ankeret får kurveverdien alene (merket anslått). Brohoder (minst 14 partier og høyst ±90 Elo) regnes som faste punkter også før de er målt. Med 16 partier er et brohode grovt (±86), og presisjonen øker for hver ekstern runde.
- **Brohodenes rating** bestemmes bare av de eksterne partiene og ankerne, og endres ikke av interne partier (testet: identisk før og etter).
