# 5×5 Nevrale Treningslaboratorium (GAIS-Spesifikasjon) & 8×8 Sjakkarena

Et 100 % lokalt treningslaboratorium for fem nevrale 5×5-sjakkbotter (`bot_1`..`bot_5`) som starter med tilfeldig initialiserte nettverksvekter og null forhåndskunnskap, og forbedrer sin stillingsvurdering gjennom kontinuerlig spill og måling etter den avtalte **GAIS-spesifikasjonen**.

Spillestyrken til de trente bottene måles i egne ratingturneringer der alle botversjoner er fryst, med barnebottene som faste referanser på rating 100. Se [kapittel 3](#3-barnebotter-rating-og-ratingturneringer).

---

## 1. Oppstartskommandoer

```bash
# 1. Installer avhengigheter
npm install

# 2. Start lokal utviklingsserver (port 3000)
npm run dev

# 3. Verifiser produksjonsbygg og TypeScript-typer
npm run build
npm run lint
```

Åpne applikasjonen i nettleseren og velg fanen **«5×5 Nevrale Lab (5 Botter)»** øverst i navigasjonen.

---

## 2. Avtalt Spesifikasjon for GAIS

### Formål og rammer
- Fem botter (`bot_1`..`bot_5`) lærer å spille 5×5-sjakk (Gardner Minichess) fra tilfeldige trekk og tilfeldig initialiserte nettverksvekter.
- All spilling, trening og lagring skjer lokalt på brukerens maskin.
- Ingen sjakkmotor, forhåndstrente modeller, åpningsbøker, menneskepartier eller innlagte brikkeverdier.
- Regelmotoren håndhever lovlige trekk og partiutfall:
  - Hvit: tårn `a1`, springer `b1`, løper `c1`, dronning `d1`, konge `e1`, bønder `a2–e2`.
  - Svart: tilsvarende brikker `a5–e5`, bønder `a4–e4`.
  - Bønder går ett felt frem, uten dobbeltsteg, rokade eller en passant.
  - Bondeforvandling på siste rad til dronning (`Q`), tårn (`R`), løper (`B`) eller springer (`N`).
  - Kongen kan ikke slås; sjakk matt avslutter partiet.
  - Patt, for lite materiell, tredje gjentakelse og 100 halvtrekk uten bondetrekk eller slag gir remis.
  - For lite materiell (vanlig sjakkregel): bare to konger, eller konge og én løper eller springer mot konge. Gjelder 5×5 og 6×6; 8×8 har regelen fra sjakkbiblioteket.
  - I treningen stoppes et parti etter 200 halvtrekk. I turnering og duell er grensen 100 halvtrekk på 5×5, 150 på 6×6 og 200 på 8×8 (se kapittel 3).

### Bottenes læring
- Hver bot har sitt eget trenbare verdinettverk (`335 → 128 → 128 → 1` MLP med ReLU og `tanh` i `[-1, +1]`).
- Botten prøver hvert lovlige trekk og vurderer stillingen som oppstår (`s_next`).
- Den ser **bare ett halvtrekk frem (1-ply)**, uten å beregne motstanderens svar.
- Forbedringen kommer utelukkende fra bedre stillingsvurdering lært gjennom erfaring.
- TD-læring bruker partiutfall med **seier `+1`, tap `−1` og remis `0`** fra riktig spillerperspektiv, og ikke-terminale overganger oppdateres mot `target = -gamma * V_target(s_next)`.

### Kontinuerlig trening og progresjonsmåling
- **Treningspartiene er målegrunnlaget for progresjonen i treningen** (når en kandidat er god nok til å fryses som ny versjon). Treningen stoppes ikke for denne målingen.
- **Progresjonsmålingen er ikke en rating.** Seiersandelen mot forrige referansemodell sier bare at kandidaten er blitt bedre enn den modellen. Spillestyrken (ratingen) måles først etterpå, i en separat ratingturnering der alle versjoner er fryst (se kapittel 3).
- Kandidaten lærer mens den spiller mot en frossen referansemodell (`M0`, `M1`, `M2`, ...).
- Første referanse (`M0`) velger uniformt tilfeldige lovlige trekk.
- Resultatene oppsummeres i påfølgende **blokker på 100 avgjorte partier** (`decidedGamesPerBlock = 100`, justerbar i grensesnittet).
- **Remiser logges, men teller ikke mot blokkstørrelsen eller i seiersandelen.**
- Måleverdi per avgjort parti:
  - `Seier = 1`
  - `Tap = 0`
  - `Seiersandel = seire / (seire + tap)`

### Progresjon (`M0 → M1 → M2...`)
- **Minst 60 seire av 100 avgjorte partier (`Seiersandel >= 60 %`) utløser neste nivå.**
- Modelltilstanden ved blokkens slutt lagres og fryses som ny referanse (`M1`, `M2`, ...).
- En trenbar kopi videreutvikles mot denne referansen.
- Hvis terskelen ikke nås, begynner neste måleblokk mot samme referanse.
- Alle modellversjoner beholdes for fremtidig bruk og sammenligning.

### Tabell, kurver og etterprøvbarhet
- For hver fullførte blokk lagres:
  - `Bot-ID`, `Referanse-ID`, `Modellversjoner` (`candidateModelVersion` + `promotedModelVersion`), `Seire`, `Tap`, `Remiser`, `Seiersandel = seire / (seire + tap)`, `Samlet antall treningspartier`, `Treningssteg` og `Tidsbruk`.
- Kurvene viser utviklingen over **både antall partier og tid** (velges med X-akse-bryter i grensesnittet), med tydelige vertikale markeringer av referansebytter (`M1`, `M2`, ...).
- Partilogger, konfigurasjon og nødvendig treningstilstand lagres i `IndexedDB` og kan eksporteres som `.json` eller `.csv` slik at resultatene kan undersøkes og treningen gjenopptas.
- Blokkresultatet beskriver prestasjonen mens kandidaten lærer underveis mot referansemodellen. Det er ikke en rating og skal ikke vises som en.

---

## 3. Barnebotter, rating og ratingturneringer

### Barnebottene er faste referanser
- Vi har 6–8 barnebotter (i dag 6: Zero v0.1, Føniks Storm, Kanon-Kaninen, Bobby Boff, Løvehjerte og Mester Mia).
- De spiller tilfeldige lovlige trekk, men velger sjakk matt i ett trekk dersom det finnes.
- De har ingen hjerne (nevralt nettverk), lærer aldri og endrer aldri spillestyrke, heller ikke under turneringer.
- Ratingen deres er låst til **100**.
- 100 er vårt valgte referansepunkt på en lokal Elo-skala for 5×5-sjakk. Alle andre ratinger skal bygge på kampresultater som er direkte eller indirekte forankret i barnebottene.
- Hver brettstørrelse (5×5, 6×6, 7×7 og 8×8) har sin egen skala med egne ratinger. Barnebottene er referanse på 100 i alle fire, og et resultat på én brettstørrelse påvirker aldri ratingen på en annen.

### Rating beregnes fra kampresultater
- Forventet poengandel for bot A mot bot B beregnes med standard Elo-formel:

  `E_A = 1 / (1 + 10^((R_B − R_A) / 400))`

- Poengsum per parti: seier = 1, remis = 0,5, tap = 0.
- Ved løpende Elo-oppdatering brukes `R_ny = R_gammel + K × (S − E)`, der S er faktisk poengsum og E er forventet poengandel for kampen.
- K-faktoren er definert ut fra hvor mange ratingpartier botten har spilt i brettstørrelsen fra før:

  | Partier spilt i brettstørrelsen | K |
  |---|---|
  | 0–29 (foreløpig) | 20 |
  | 30–89 | 14 |
  | 90–179 | 10 |
  | 180 eller flere | 8 |

- Referansebottene er unntatt fra oppdateringen og beholder alltid rating 100, også inne i beregningen underveis i en turnering.

### Foreløpig og bekreftet rating
- En rating registreres først når botten har spilt minst **10 ratingpartier** i brettstørrelsen (Norges Sjakkforbund krever 5 tellende partier). Under 10 partier vises «Ikke målt» med antall partier, for eksempel «6/10».
- Fargen på ratingen viser hvor mange partier den bygger på: **oransje** fra 10 (foreløpig), **gul** fra 30 (målt) og **grønn** fra 50 (godt målt).
- Vi tildeler aldri en bot en vilkårlig verdi (for eksempel 800 eller 1000) og behandler den som målt rating.
- Nye botversjoner har **ukjent rating** («Ikke målt») til de er kalibrert i en ratingturnering.
- Hvis beregningen trenger en startverdi for en bot uten rating, er dette en **foreløpig startverdi**. Den skal holdes tydelig adskilt fra bekreftet rating og aldri vises eller eksporteres som målt rating.
- **Foreløpig startrating** gjelder bare botter med **0 ratingpartier** i brettstørrelsen. Den regnes ut slik:
  - En D0-bot som har slått en tidligere versjon, starter på ratingen til versjonen den slo, pluss gjennomsnittlig økning per versjon. Økningen er stigningstallet gjennom de målte D0-bottene (minst 3, ellers standard 12 poeng per versjon). Har den slåtte versjonen ingen rating, går regelen et steg lenger tilbake.
  - En D1-versjon starter på D0-versjonens rating pluss gjennomsnittlig D-gevinst fra Dybde-tabellen. Finnes ingen målte par ennå, brukes D0-versjonens rating.
  - Botter uten grunnlag, for eksempel 6×6 og 8×8 der ingen er målt, starter på 100.
  - Barnebotter (kids) står alltid fast på 100.
  - Den foreløpige verdien lagres aldri som rating, regnes ut på nytt hver gang og eksporteres aldri. Eksporten krever fortsatt 10 ratingpartier.
  - Etter første turnering med lagring har botten ekte ratingpartier og følger reglene over.
- En rating skal kunne underbygges av kampresultatene den bygger på.
- Under tidligere trening fikk de beste bottene beregnet rating over 300. Det tilsvarer omtrent 200 poeng framgang fra utgangspunktet 100, men bare dersom målingene brukte samme kalibrering. Disse tallene regnes ikke som bekreftet før de er målt på nytt etter reglene her.

### Dybde D
- D er hvor mange halvtrekk ekstra en bot ser frem. D0: botten prøver hvert av sine egne trekk og vurderer stillingen som oppstår. D1: den sjekker i tillegg alle svarene motparten kan gi, og velger trekket der motpartens beste svar gjør minst skade.
- Alle botter som ikke har D satt, er D0. Navnet vises med D, for eksempel «M21-D0».
- **D er en del av botten.** Samme hjerne med ulik D er to forskjellige botter med hver sin rating, for eksempel M21-D0 og M21-D1. En D1-versjon lages fra botsiden og starter som «Ikke målt».
- **I turneringen** spiller hver bot med sin egen D, og D0- og D1-botter kan møtes fritt. Turneringen bare måler, så forskjellen viser hva ett ekstra halvtrekk er verdt i rating.
- **I trening har alle parter samme D.** En bot som trenes med D1, spiller med D1 mot en referanse som også er D1, og versjonene som fryses blir D1. D0- og D1-trening blandes aldri.
- D1 finnes foreløpig bare på 5×5. Barnebottene er alltid D0.

### Partilengde i turnering og duell
- 5×5: maks 100 halvtrekk (50 trekk hver). 6×6: maks 150. 8×8: maks 200. Når grensen nås, er partiet remis.
- Fanen **Duell** setter to botter mot hverandre med fryste hjerner, like mange partier med hver farge og samme regler som turneringen. Duellen gir et anslag på ratingforskjellen, men endrer ingen rating.

### Trening og ratingmåling holdes atskilt
- Trening brukes til å utvikle flere botvarianter i ulike styrkeklasser.
- I ratingturneringer er alle botversjoner fryst og lærer ikke underveis.
- Etter trening fryses de nye versjonene, og de testes i en separat ratingturnering for å måle spillestyrken deres.

### Status i koden (16.11.2026)
Dagens kode følger ikke alle reglene over ennå. Kjente avvik:
- Botter uten rating i en brettstørrelse får 100 som intern startverdi. Grensesnittet viser «Ikke målt», men startverdien er ikke merket som foreløpig i lagrede data.
- Treningslaben har ennå ikke noe valg for D. All trening skjer med D0.
- Dagens 5×5-tall stammer delvis fra en tidligere kalibrering som skalerte ratingene inn i området 100–300, og er derfor ikke bekreftet etter reglene over.
