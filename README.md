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
  - Patt, tredje gjentakelse og 100 halvtrekk uten bondetrekk eller slag gir remis. Maksimalt 200 halvtrekk per parti gir remis.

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
- Vi tildeler aldri en bot en vilkårlig verdi (for eksempel 800 eller 1000) og behandler den som målt rating.
- Nye botversjoner har **ukjent rating** («Ikke målt») til de er kalibrert i en ratingturnering.
- Hvis beregningen trenger en startverdi for en bot uten rating, er dette en **foreløpig startverdi**. Den skal holdes tydelig adskilt fra bekreftet rating og aldri vises eller eksporteres som målt rating.
- En rating skal kunne underbygges av kampresultatene den bygger på.
- Under tidligere trening fikk de beste bottene beregnet rating over 300. Det tilsvarer omtrent 200 poeng framgang fra utgangspunktet 100, men bare dersom målingene brukte samme kalibrering. Disse tallene regnes ikke som bekreftet før de er målt på nytt etter reglene her.

### Trening og ratingmåling holdes atskilt
- Trening brukes til å utvikle flere botvarianter i ulike styrkeklasser.
- I ratingturneringer er alle botversjoner fryst og lærer ikke underveis.
- Etter trening fryses de nye versjonene, og de testes i en separat ratingturnering for å måle spillestyrken deres.

### Status i koden (16.11.2026)
Dagens kode følger ikke alle reglene over ennå. Kjente avvik:
- Turnering-fanen har en modul for «Trening under turnering», der botter lærer mens de spiller og nye varianter (for eksempel M21.1) lagres. Det bryter med at ratingturneringer skal være fryst.
- Inne i turneringsberegningen oppdateres også barnebottenes Elo underveis. Den lagrede ratingen deres forblir 100, men beregningen av de andre bottene er derfor ikke forankret i en fast 100.
- Botter uten rating i en brettstørrelse får 100 som intern startverdi. Grensesnittet viser «Ikke målt», men startverdien er ikke merket som foreløpig i lagrede data.
- Knappen «Oppdater rating» lagrer som standard bare ratinger som er partall og ikke allerede brukt av en annen bot. Det er ikke en del av reglene over.
- Dagens 5×5-tall stammer delvis fra en tidligere kalibrering som skalerte ratingene inn i området 100–300, og er derfor ikke bekreftet etter reglene over.
