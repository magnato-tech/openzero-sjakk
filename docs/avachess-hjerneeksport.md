# Hjerneeksport fra OpenZero til AvaChess – kontrakt og endepunkter

**Versjon:** 2-utkast · **Dato:** 16. november 2026 · **Fra:** OpenZero (treningsappen) · **Til:** AvaChess-teamet

Dette dokumentet erstatter forslaget `avachess-trained-bot.v1` med conv-nett. Målet er at en hjerne skal spille **nøyaktig likt** i AvaChess som i OpenZero, der ratingen er målt. Da må AvaChess kjøre vårt nettverk med vår brettkoding og vår trekkregel. Vektene våre kan ikke regnes om til et 3×3-conv-nett med 8 filtre.

**Vi eksporterer bare hjernen**, altså nettverket, vektene og trekkregelen. Bottene som figurer følger ikke med. Navn, utseende, farger, persona og annen grafisk konfigurasjon hører til AvaChess og settes der. En pakke er bare en konfigurasjon for **ett brettformat og én rating**. AvaChess kopierer den inn i sin egen bot for samme format og rating.

**Endringer i versjon 2**
- Et parti på 5×5 stoppes nå etter **100 halvtrekk** (var 200) og regnes som remis. Se kapittel 2.
- Ny remisregel: **for lite materiell** (bare to konger, eller konge og én løper eller springer mot konge). Se kapittel 2.
- Ny egenskap: **dybde D**, hvor mange ekstra halvtrekk hjernen ser frem. D0 er trekkregelen fra versjon 1. D1 ser også motpartens svar. Se kapittel 3 og 5.

---

## 1. Kort oppsummering

| | Forslag fra AvaChess | Dette dokumentet |
|---|---|---|
| Nettverk | 3×3-conv, 8 filtre, 13 plan, hode 16 | MLP 335 → 128 → 128 → 1 (59 649 parametere) |
| Inndata | 13 plan × N×N | 335 tall (brikker, tellere, gjentakelser) for 5×5 |
| Trekkregel | ikke spesifisert | Dybde D0: 1 halvtrekk fremover. D1: også motpartens svar. Matt i ett tas alltid, lik verdi avgjøres tilfeldig |
| Brett | 5×5 først | 5×5 først (6×6 og 8×8 senere, egne rekker) |
| Rating | partall 100–2000, én per plass | samme hylleplasser, regnet ut fra målt Elo |
| Vekter | JSON-tall | float32 som base64 (se 4.3) |
| Overføring | ikke spesifisert | OpenZero sender (push) til AvaChess med `PUT` |

---

## 2. Spillereglene for 5×5 (må være like hos dere)

Nettet er trent og målt med disse reglene. Avviker reglene i AvaChess, spiller hjernen ikke som målt.

- **Brett:** 5×5, ruter `a1`–`e5`. Ruteindeks `sq = rad × 5 + kolonne`, der `a1 = 0`, `e1 = 4`, `a5 = 20`, `e5 = 24`.
- **Startstilling (Gardner):** Hvit `a1` tårn, `b1` springer, `c1` løper, `d1` dronning, `e1` konge, bønder `a2`–`e2`. Svart speilvendt på rad 5 og 4. Hvit begynner.
- **Bønder:** ett felt frem, slår ett felt diagonalt frem. Ikke dobbeltsteg, ikke en passant.
- **Ingen rokade.**
- **Bondeforvandling** på siste rad til dronning, tårn, løper eller springer (alle fire er egne trekk).
- **Kongen kan ikke slås.** Trekk som setter egen konge i sjakk er ulovlige.
- **Slutt på partiet,** sjekket i denne rekkefølgen etter hvert trekk:
  1. Motstanderen har ingen lovlige trekk: sjakk matt hvis kongen står i sjakk, ellers patt (remis).
  2. For lite materiell: bare de to kongene står igjen, eller én konge med én løper eller én springer mot en konge. Ingen bønder, tårn eller dronninger, og ikke mer enn én løper eller springer til sammen: remis.
  3. Samme stilling (brett + hvem som er i trekket) for tredje gang siden siste bondetrekk eller slag: remis.
  4. 100 halvtrekk uten bondetrekk eller slag: remis.
  5. **100 halvtrekk totalt** (50 trekk hver): partiet stoppes og regnes som remis. Ratingene måles med denne grensen.

Brettkodingen (kapittel 4.1, indeks 302) deler fortsatt antall halvtrekk på 200. Det er slik nettet er trent, og det endres ikke av grensen over.

Andre brett får egne grenser når de eksporteres: 150 halvtrekk på 6×6 og 200 på 8×8.

---

## 3. Hvordan en hjerne velger trekk

Hver hjerne har en **dybde D**: hvor mange halvtrekk ekstra den ser frem. D står i pakken (kapittel 5). Samme vekter med ulik D er to forskjellige hjerner med hver sin rating, fordi de spiller ulikt sterkt.

### 3.1 D0: ett halvtrekk frem

For hvert lovlige trekk `m` i stillingen `s`:

1. Spill trekket: `s' = s + m`.
2. Hvis `s'` er slutt på partiet: poeng = **1,0** hvis spilleren som trakk vant (matt), ellers **0,0** (remis).
3. Ellers: koder `s'` til 335 tall (kapittel 4.1) og regn `poeng = −nett(s')`. Nettet vurderer stillingen fra den som er i trekket i `s'`, altså motstanderen. Derfor minus.
4. Legg til tilfeldig støy **bare på trekk som ikke avslutter partiet**: `støy = (u − 0,5) × 2 × 0,015`, der `u` er uniformt i [0, 1). Det samme gjøres i OpenZero-turneringene, der ratingen er målt.
5. Velg trekket med høyest poeng. Er flere like (forskjell ≤ 1e-6), velg ett av dem tilfeldig.

Hjernen ser bare ett halvtrekk fremover og søker ikke dypere. Matt i ett trekk blir derfor alltid valgt.

### 3.2 D1: ser også motpartens svar

Poengene er sett fra spilleren som skal trekke (`meg`).

1. Finnes det trekk som gir sjakk matt med en gang, velg ett av dem tilfeldig (uniformt). Ingen støy.
2. Ellers, for hvert lovlige trekk `m`: spill `s' = s + m`.
   - Er `s'` slutt på partiet: poeng = **0,0** (remis; matt er allerede tatt i punkt 1).
   - Ellers: for hvert lovlige svar `r` fra motparten, spill `s'' = s' + r`:
     - Er `s''` slutt på partiet: verdi = **−1,0** hvis motparten satte matt, **0,0** ved remis.
     - Ellers: verdi = **+nett(s'')**. I `s''` er det `meg` som er i trekket igjen, så verdien skal ikke snus.
   - Poeng for `m` = **den laveste verdien** blant alle svarene (motparten velger det beste svaret for seg).
3. Legg til samme støy som i D0, bare på trekk der `s'` ikke er slutt på partiet.
4. Velg trekket med høyest poeng. Er flere like (forskjell ≤ 1e-6), velg ett av dem tilfeldig.

D1 tar altså alltid matt i ett, og unngår trekk som lar motparten sette matt i neste trekk når det finnes et annet trekk. På 5×5 regner D1 omtrent 8 ganger så mye som D0 per trekk.

### 3.3 Hylleplass 100

**Hylleplass 100** er barnebottene, alltid med D0: et nett der alle vekter er 0. Da gir regelen over tilfeldige lovlige trekk, men matt i ett når det finnes. Vi leverer plass 100 som en vanlig pakke med nullvekter, så dere bruker samme kode for alle plasser.

---

## 4. Nettverket

### 4.1 Inndata: 335 tall for stillingen `s'`

Alle verdier starter på 0.

| Indeks | Innhold |
|---|---|
| 0–299 | 12 brikkeplan × 25 ruter. Plan 0–5 = hvit bonde, springer, løper, tårn, dronning, konge; plan 6–11 = svart i samme rekkefølge. `x[plan × 25 + sq] = 1` |
| 300 | Hvem er i trekket: +1 hvit, −1 svart |
| 301 | `min(1, halvtrekk siden bondetrekk/slag ÷ 100)` |
| 302 | `min(1, halvtrekk i partiet ÷ 200)` |
| 303 | 1 hvis stillingen har forekommet minst 2 ganger (inkludert nå) siden siste bondetrekk/slag |
| 304 | 1 hvis den har forekommet minst 3 ganger |
| 305–329 | Gjentakelseskart per målrute (se under) |
| 330 | Andel trekk som gir en stilling som er sett 2+ ganger før |
| 331 | Andel trekk som gir en stilling som er sett nøyaktig 1 gang før |
| 332 | 1 hvis stillingen før `s'` var en gjentakelse (sett 2+ ganger) og trekket inn i `s'` ikke var bondetrekk eller slag |
| 333 | `min(1, antall stillinger sett 2+ ganger ÷ 10)` |
| 334 | `min(1, antall ulike stillinger i gjentakelseshistorikken ÷ 20)` |

**Gjentakelseskartet (305–334)** regnes bare når halvtrekkstelleren er over 0, historikken har mer enn én stilling og partiet ikke er slutt. For hvert lovlige trekk i `s'` som verken er bondetrekk eller slag: finn stillingen trekket gir, og slå opp hvor mange ganger den er sett. Sett 2+ ganger: `x[305 + målrute] = 1`. Sett 1 gang: `x[305 + målrute] = max(gammel verdi, 0,5)`. Andelene i 330 og 331 deles på antall lovlige trekk i `s'` (minst 1).

«Historikk» er en telling per stilling (brett + hvem i trekket). Den nullstilles ved bondetrekk eller slag.

Kodingen har detaljer som er lette å gjøre feil. Vi leverer derfor referansekode og testvektorer (kapittel 7), så dere kan sjekke at dere får nøyaktig de samme 335 tallene.

### 4.2 Beregning

```
h1 = ReLU(W1 · x + b1)     # 335 → 128
h2 = ReLU(W2 · h1 + b2)    # 128 → 128
v  = tanh(W3 · h2 + b3)    # 128 → 1, verdi i [−1, 1] for den som er i trekket
```

### 4.3 Vektene

Alle 59 649 parametere ligger i én vektor i denne rekkefølgen:

| Del | Antall | Indeksering |
|---|---|---|
| W1 | 42 880 | `W1[j × 335 + i]` (j = skjult enhet 0–127, i = inndata 0–334) |
| b1 | 128 | |
| W2 | 16 384 | `W2[k × 128 + j]` |
| b2 | 128 | |
| W3 | 128 | |
| b3 | 1 | |

Vektoren sendes som **float32, little-endian, base64** (238 596 byte, cirka 318 kB som tekst), med SHA-256 av de rå bytene.

Base64 og ikke JSON-tall fordi: én hjerne som JSON-tall blir cirka 700 kB, og en Firestore-tabell med 59 649 elementer indekseres per element. Det går over grensen på 40 000 indeksoppføringer per dokument, så lagring i `botLibrary/{board}_{rating}` ville feilet. Én base64-streng holder seg godt under 1 MiB.

---

## 5. Pakkeformat: `openzero-brain.v1`

```json
{
  "schema": "openzero-brain.v1",
  "board": "5x5",
  "rating": 102,
  "network": {
    "type": "openzero-mlp-value.v1",
    "encoding": "openzero-5x5-state335.v1",
    "inputDim": 335,
    "hidden1": 128,
    "hidden2": 128,
    "activations": ["relu", "relu", "tanh"],
    "paramCount": 59649,
    "paramsF32Base64": "…",
    "sha256": "…"
  },
  "policy": {
    "type": "openzero-1ply-value.v1",
    "tieBreakNoise": 0.015,
    "mateInOne": "always"
  }
}
```

For en hjerne med D1 ser `policy` slik ut:

```json
"policy": {
  "type": "openzero-minimax-value.v1",
  "searchDepth": 1,
  "tieBreakNoise": 0.015,
  "mateInOne": "always"
}
```

Mangler `searchDepth`, er hjernen D0.

**Regler for feltene**

- `rating` er hylleplassen: partall fra 100 til 2000. Vi regner den ut fra den målte Elo-ratingen ved å runde til nærmeste partall. Hvis to hjerner lander på samme plass, sender vi bare den ene.
- `board` er brettformatet: `5x5`, `6x6`, `7x7` eller `8x8`. Hvert format har sin egen ratingskala.
- `network` og `policy` er hjernen. Det er dette AvaChess kopierer inn i sin bot med samme `board` og `rating`.
- Vi sender bare hjerner der ratingen er målt i en egen ratingturnering med fryste botter og barnebottene fast på 100. Hvilken bot hjernen kommer fra, og hvordan ratingen ble målt, holder vi rede på hos oss. Det sendes ikke.
- Plass 100 sendes med nullvekter.
- Samme `(board, rating)` erstatter forrige import, som dere har beskrevet.
- Navn, figur, persona og annen grafisk konfigurasjon sendes ikke. Det er bare hjernen som eksporteres.
- Vi sender bare D0-hjerner til dere har bekreftet at dere støtter D1 (spørsmål 7 i kapittel 8).

---

## 6. Endepunkter (hos AvaChess)

OpenZero kjører bare lokalt på én PC og har ingen tjener. Dere kan derfor ikke hente fra oss. Vi foreslår at **OpenZero sender (push)** til endepunkter hos dere, og at fil fortsatt fungerer som reserve.

**Base-URL:** `https://<deres-domene>/api/bot-library/v1` (én for staging og én for produksjon)

**Autentisering:** `Authorization: Bearer <nøkkel>`. Nøkkelen gir bare tilgang til hjernebiblioteket. Vi lagrer den lokalt hos admin og aldri i kode eller eksportfiler.

| Metode og sti | Hva det gjør | Svar |
|---|---|---|
| `GET /brains?board=5x5` | Liste over plassene som finnes | `200` `[{ "rating": 102, "sha256": "…", "importedAtIso": "…" }]` |
| `GET /brains/5x5/102` | Én hel pakke, for kontroll | `200` pakke · `404` hvis tom |
| `PUT /brains/5x5/102` | Laster opp eller erstatter én plass. Body = pakken. `board` og `rating` i body må være like stien | `200` lagret · `400` valideringsfeil med liste over feil · `401`/`403` nøkkel |
| `PUT /brains/5x5/102?dryRun=true` | Validerer uten å lagre | `200` ok eller `400` feil |
| `POST /brains:validate` | Som `dryRun`, men for en hel `.jsonl`-fil | `200` med resultat per linje |

**Validering hos dere:** `schema`, `board`, `rating` (partall 100–2000), `network.type`, `encoding`, `paramCount = 59649`, at base64 dekoder til 238 596 byte, at SHA-256 stemmer og at ingen verdi er NaN eller uendelig.

**Idempotens:** samme pakke to ganger gir samme resultat. Vi sammenligner `sha256` fra `GET /brains` og sender bare plasser som er nye eller endret.

**Fil som reserve:** `openzero-brains-5x5-<dato>.jsonl`, én pakke per linje. Den kan limes inn eller lastes opp i deres admin som i dag.

---

## 7. Det vi leverer i tillegg

1. **Referansekode** (TypeScript, uten avhengigheter): 5×5-reglene, kodingen til 335 tall, nettverket og trekkvalget. Dere kan bruke den direkte eller sammenligne med deres egen.
2. **Testvektorer:** cirka 50 stillinger fra ekte partier, hver med de 335 forventede inndataene, nettverkets svar for én kjent hjerne og poeng for hvert lovlige trekk (uten støy). Godkjent når alle tall stemmer innenfor 1e-5.
3. **Plass 100** med nullvekter.

---

## 8. Spørsmål vi trenger svar på fra dere

1. Bruker AvaChess de samme 5×5-reglene som i kapittel 2 (særlig: ingen dobbeltsteg, for lite materiell, 3 gjentakelser, 100 halvtrekk uten bondetrekk eller slag, og at partiet stoppes etter 100 halvtrekk)?
2. Holder spillet i AvaChess rede på gjentakelser og trekktellere (de trengs i kodingen)?
3. Kjører hjernen i nettleseren (TypeScript/JavaScript)? Da kan referansekoden brukes direkte.
4. Base-URL for staging og produksjon, og hvordan vi får en API-nøkkel.
5. Er dere enige i push med `PUT` per plass, eller ønsker dere noe annet?
6. Er det greit at plass 100 er nullvekter (tilfeldige trekk og matt i ett)?
7. Kan dere støtte D1 (kapittel 3.2)? Da kan samme hylle inneholde både D0- og D1-hjerner, hver på plassen ratingen deres gir.

---

## 9. Status hos oss

- Hylleplassene fylles først når ratingene er **målt på nytt** etter de nye ratingreglene (fryste botter, barnebotter fast på 100). Dagens tall regnes ikke som bekreftet.
- Alle hjerner hos oss er D0 i dag. D1-versjoner kan lages og måles, men sendes ikke før dere har svart på spørsmål 7.
- Første runde er bare 5×5. 6×6, 7×7 og 8×8 kommer senere med samme pakkeformat, men egen brettkoding (`network.encoding`) per format. 7×7 har ingen motor hos oss ennå.
- Eksport, referansekode og testvektorer bygges når dere har svart på spørsmålene i kapittel 8.
