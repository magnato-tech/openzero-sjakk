# 5×5 Nevrale Treningslaboratorium (GAIS-Spesifikasjon) & 8×8 Sjakkarena

Et 100 % lokalt treningslaboratorium for fem nevrale 5×5-sjakkbotter (`bot_1`..`bot_5`) som starter med tilfeldig initialiserte nettverksvekter og null forhåndskunnskap, og forbedrer sin stillingsvurdering gjennom kontinuerlig spill og måling etter den avtalte **GAIS-spesifikasjonen**.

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

### Kontinuerlig trening og måling
- **Treningspartiene er også målegrunnlaget.** Treningen stoppes ikke for separat evaluering.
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
- Blokkresultatet beskriver prestasjonen mens kandidaten lærer underveis mot referansemodellen.
