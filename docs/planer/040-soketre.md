# Plan 040: Vårt eget søketre (8×8 først), i to steg

**Status:** Revidert forslag 20.11.2026, ikke godkjent for bygging. Ingenting er bygget.
**Gjelder:** ply-søket for 8M og 8MV2 på 8×8 (`plySearch8x8.ts`). Samme oppskrift kan senere brukes på 5×5 og 6×6. Dagens botter, vekter og ratinger røres ikke.

## Mål og tilnærming
Boosting av ratingen med et søketre som bruker **nettverket som eneste vurdering**. Vi bygger det selv etter kjente prinsipper og bruker ferdige JS-motorer (Betafish, dig0w/JavaScript-Chess-AI, begge MIT) bare som oppskrift å sammenligne med. `chessops` (GPL-3.0) tas ikke inn uten lisensavklaring.

Arbeidet deles i to steg:
- **Steg 1 (nå): enklest mulige løsning.** Tvungne trekk først, i riktig rekkefølge, ned til ply-dybden. Mål: finne beste trekk raskere (færre noder) slik at samme tid gir dypere søk. Gir **samme svar** som i dag ved fast dybde.
- **Steg 2 (deretter): raskere modell som forkaster ufruktbare grener.** Pruning, transposisjonstabell, raskere nettverk og trekkgenerator.

## Grunnprinsipper (gjelder alt)
1. **Fakta inn, mening lært.** Søket bruker nettets verdi som eneste verdi. Ingen håndlagt evaluering og ingen faste brikkeverdier. Unntak er reglene (matt, patt og remis) og en enkel **rangering av brikketyper som bare brukes til å sortere trekk** (se «Rangering for sortering»). Rangeringen gir ingen verdi og påvirker aldri en score.
2. **Steg 1 endrer ikke spillestyrken ved fast dybde.** Rekkefølgen påvirker bare hastighet. Samme score for alle rottrekk som søket uten rekkefølge, bevist på hundrevis av stillinger.
3. **Ply-dybden er et ratingnivå.** Vi søker aldri dypere enn valgt ply, heller ikke i slagrekker. En bot med ply 3 er en annen spiller enn samme bot med ply 2, og de får hver sin rating (egen rad i tabellene, som D1 i dag). Dermed holdes ratingnivåene rene og nyanserte.
4. **Matt i ett trekk først og samme støy ved roten som D0 og D1.** Ply 1 og 2 gir fortsatt nøyaktig D0- og D1-poengene.
5. **Reproduserbart:** samme seed og innstillinger gir samme trekk.
6. **Mål før og etter:** noder, noder per sekund, nådd dybde og Elo (Hurtigrating mot referanselisten).
7. **Ingen endring i vekter eller eksisterende ratinger.**

## Steg 1: tvungne trekk først

### Hva som er «tvungne trekk»
Trusler og slag, definert **uten brikkeverdier**:
- **Våre tvungne trekk:** mattrekk, sjakk, og slag av brikke.
- **Motpartens trusler mot oss, og trekk som svarer på dem:**
  - Slagtrussel: en av våre brikker står angrepet av motparten uten å være forsvart, eller har flere angripere enn forsvarere (tall fra angrepsfaktaene vi allerede regner ut). Svar: flytte brikken, slå angriperen, eller forsvare.
  - Sjakk mot oss: alle lovlige trekk er svar (flytte kongen, slå, blokkere).
  - Mattrussel: motparten har matt i ett trekk hvis det var deres tur. Finnes ved et «passeringstrekk» (bytt tur, se om motparten har et mattrekk). Svar er trekk som fjerner trusselen.
- Uten verdier: at et slag er «godt» eller «dårlig» avgjør nettet. Rekkefølgen sier bare hva som sees først.

### Rangering for sortering (avgjort 20.11.2026)
Bare for rekkefølgen, aldri for score. Foretrukket rekkefølge fra høyest til lavest: **dronning, tårn, løper og hest (like), bonde.** Løper og hest har samme rang. Kongen slås aldri og står utenfor. Dette er ingen brikkeverdi: det er ikke tall, det brukes ikke i evalueringen, og nettet avgjør fortsatt hva et slag er verdt. Fordi det bare endrer rekkefølgen, gir søket nøyaktig samme score med og uten rangeringen (testes). Vi gir altså ikke brikkene noen verdi, bare en foretrukket sorteringsrekkefølge.

### Rekkefølge i alle noder (alltid tvungne trekk først)
1. Mattrekk (avslutter søket i noden).
2. Beste trekk fra forrige dybde (iterativ fordypning gir optimal rekkefølge uten verdier).
3. Sjakk.
4. Slag. Først slag av uforsvarte brikker, så slag på felt med flere angripere enn forsvarere. Innenfor hver gruppe sorteres slagene etter rangeringen for sortering (se under): den slagne brikken med høyest rang først, og med lik rang den slående brikken med lavest rang først.
5. Svar på motpartens trusler (flytte, slå angriperen, forsvare).
6. Våre trusler (trekk som skaper nye slagtrusler eller sjakk neste trekk).
7. Resten.

Rekkefølgen brukes ved roten og i alle noder ned til ply-dybden. Slagrekker spilles ferdig innenfor ply-dybden, men ikke utover: ingen forlengelse og ingen utvidet søk ved bladene. (Se «Horisonteffekten» under.)

### Bygging (steg 1)
- Ny hjelper `classifyMoves8x8` som merker trekk (mattrekk, sjakk, slag, svar på trussel, vår trussel) og sorterer. Ingen verdier.
- Plugg inn i `plySearch8x8.ts` bak en bryter (`forcedFirst`), slik at søket uten bryter fortsatt finnes som fasit.
- Mål: noder og tid for ply 2–4 på stillingssettet, med og uten bryter.

### Tester og godkjenning (steg 1)
- **Identitet:** med og uten `forcedFirst` gir samme score for alle rottrekk ved fast dybde (50–300 stillinger, 842- og 2122-nett).
- **D0/D1-likhet** ved ply 1 og 2 uendret, matt-i-to-test uendret.
- **Gevinst:** minst noen titalls prosent færre noder ved ply 3–4, målt og rapportert. Faller det ikke, tar vi det som funn og går videre til steg 2.
- tsc, eksisterende tester og 8M-identitetsskript (sjekksum 1849131649).

### Horisonteffekten (bevisst akseptert i steg 1)
Siden vi stopper på ply-dybden, ser en bot med ply 2 et slag, men ikke gjenslaget som kommer i ply 3. Det er prisen for rene ratingnivåer per ply. I steg 2 legger vi inn en **påskrudd** begrenset forlengelse som bare følger tvungne trekk (gjenslag, sjakkflukt), slik at den kan måles som et eget alternativ med egen rating.

## Steg 2: raskere modell som forkaster ufruktbare grener

### Raskere vurdering per node (rene hastighetsgrep)
- **Sparsom første lag:** dagens `forward` løper over alle 2122 inntak for hver av 128 enheter, selv om nesten alle er null (ca. 270 000 sjekker per kall). Lag en vei som bare bruker aktive inntak (transponert kopi av første lag). Samme tall (maks avvik 1e-6, bevist på 5000 stillinger).
- **Inkrementell første lag (NNUE-stil)** for de vanlige inntakene: bare endringene fra et trekk oppdateres.
- **Egen rask trekkgenerator** på brettet (bygger videre på den raske mobilitetstelleren vi allerede har) i stedet for `chess.js` i søket.

### Pruning og tabell (forkaste grener)
- **Alfa-beta** blir bedre av steg 1 sin rekkefølge. Mål: andel kutt ved første trekk.
- **Transposisjonstabell** (Zobrist): lagrer score, dybde, type og beste trekk. Remisstillinger lagres ikke.
- **Null-move-beskjæring** og **late move reductions**: trekk som ikke er tvungne og kommer sent i rekkefølgen søkes grunnere. Disse endrer svaret, så de er påskrudde valg som måles med Elo.
- **Futility:** på siste ply hoppes trekk over som ikke kan nå alfa uten å være tvungne.
- **Aspirasjonsvindu og principal variation search.**
- **Tvungen forlengelse** (se over) som egen bryter.

### Godkjenning (steg 2)
Rene hastighetsgrep godkjennes på identisk score. Grep som endrer spillet (beskjæring, reduksjoner, forlengelse) godkjennes bare på Elo-gevinst med intervall mot referanselisten.

## Risiko
- **Ikke trent nett:** 8MV2-0 er ikke trent på 8×8. Hastighetsmål er uavhengige av det, men Elo-gevinst måles best på en trent bot.
- **Trusseldeteksjon koster:** mattrussel-sjekken (passeringstrekk) er en ekstra trekkgenerering per node. Den kan gi mer enn den koster ved ply 3–4, men det måles i steg 1, og vi kan slå den av.
- **Transposisjoner og remis:** repetisjon og 50-trekksregelen gjør tabellen unøyaktig. Vi tester det separat.
- **Tid:** målet er dybde 4 på noen sekunder, ikke dybde 10.

## Avgjort (20.11.2026)
- Ply-dybden er ratingnivået: ingen søk utover valgt ply i steg 1. Hver ply-dybde får egen rating og egen rad.
- Trekkrekkefølgen bruker ingen brikkeverdier. Den bruker trusler og slag (angrepsfakta), forrige dybdes score og en enkel rangering av brikketyper bare til sortering: dronning, tårn, løper og hest (like), bonde.

## Åpne punkter
1. **Forfremmelse til dronning** (og andre forvandlinger) regnes ikke som tvungent trekk fordi det ikke er nevnt. Skal de komme i gruppen «slag» eller vente?
2. **«Våre trusler» (punkt 6):** bare ved roten, eller i alle noder? Jeg foreslår alle noder hvis målingene viser at det lønner seg.
3. **Rekkefølge mellom sjakk og slag:** sjakk er satt først. Si fra hvis slag bør komme før sjakk.

## Estimat
Steg 1: bygge og måle på én til to dager med agentarbeid og min kontroll. Steg 2: flere dager, delt i delsteg som hver har egen måling og godkjenning.
